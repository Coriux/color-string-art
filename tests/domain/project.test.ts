import { describe, expect, it } from 'vitest'
import { defaultErrorMetric, type LayerSequence } from '../../src/engine/types.ts'
import { defaultPinNumbering } from '../../src/domain/pinNumbering.ts'
import { defaultThreadLibrary } from '../../src/domain/threadLibrary.ts'
import type { SolveResult } from '../../src/engine/solver.ts'
import { buildSpinSteps } from '../../src/domain/spinSteps.ts'
import { neutralAdjustments } from '../../src/domain/imageAdjustments.ts'
import { defaultPortraitPrep } from '../../src/domain/portraitPrep.ts'
import { segmentLengthMm } from '../../src/engine/geometry.ts'
import { meanCoverageOf } from '../../src/engine/layerStack.ts'
import { truncateResult } from '../../src/domain/threadLength.ts'
import {
  fullSolveOf,
  hasSecondaryInputChanged,
  hashSequences,
  isPortraitPrepActive,
  isResultCurrent,
  parseProject,
  projectChromaWeight,
  projectEngine,
  projectVividColors,
  resultInputFingerprint,
  withEngine,
  activeLines,
  extendedTarget,
  secondaryInputFingerprint,
  serializeProject,
  withNewResult,
  withThreadLength,
  withVividColors,
  type Project,
} from '../../src/domain/project.ts'

const sequencesA: LayerSequence[] = [
  {
    start: { pin: 3, direction: 'cw' },
    steps: [
      { pin: 10, direction: 'ccw' },
      { pin: 20, direction: 'cw' },
    ],
  },
]

const sequencesB: LayerSequence[] = [
  {
    start: { pin: 3, direction: 'cw' },
    steps: [
      { pin: 10, direction: 'ccw' },
      { pin: 21, direction: 'cw' },
    ],
  },
]

const buildSolveResult = (sequences: LayerSequence[]): SolveResult => ({
  sequences,
  linesPerLayer: [2],
  metersPerLayer: [1.5],
  meanCoverage: 0.42,
  lineOrder: [0, 0],
  stoppedBecause: 'noGain',
})

const buildProject = (): Project => ({
  schemaVersion: 1,
  id: 'p1',
  name: 'Test project',
  createdAt: '2026-12-09T10:00:00.000Z',
  sourceImageDataUrl: 'data:image/png;base64,AAAA',
  crop: { left: 1, top: 2, size: 300 },
  weightsPng: 'data:image/png;base64,BBBB',
  frame: {
    pinCount: 288,
    hoopDiameterMm: 500,
    nailDiameterMm: 2,
    threadDiameterMm: 0.5,
    minPinGap: 10,
    simResolution: 256,
  },
  background: '#000000',
  numbering: defaultPinNumbering,
  threads: defaultThreadLibrary.slice(0, 2),
  metric: defaultErrorMetric,
  totalBudgetMeters: 500,
  layerBudgetMeters: [100, undefined, 50],
  adjustments: { ...neutralAdjustments },
  focusMode: false,
  vividColors: false,
  portraitPrep: { ...defaultPortraitPrep },
  engine: 'layered',
  result: {
    sequences: sequencesA,
    linesPerLayer: [2],
    metersPerLayer: [1.5],
    meanCoverage: 0.42,
    sequencesHash: hashSequences(sequencesA),
  },
  progressBySequencesHash: {
    [hashSequences(sequencesA)]: { position: 1, bookmarks: [0], blockSize: 10, tempoMs: 800 },
  },
  archivedResults: {},
})

describe('project serialization', () => {
  it('serialize/parse round trip is lossless', () => {
    const project = buildProject()
    expect(parseProject(serializeProject(project))).toEqual(project)
  })

  it('parse rejects schemaVersion 2 with readable error', () => {
    const json = JSON.stringify({ ...buildProject(), schemaVersion: 2 })
    expect(() => parseProject(json)).toThrow('Unknown project version 2 – this app can only read version 1.')
  })

  it('parse rejects non-JSON and missing schemaVersion with errors', () => {
    expect(() => parseProject('not json')).toThrow(/project file/)
    expect(() => parseProject('{"id":"x"}')).toThrow(/project version/)
  })
})

describe('parseProject validation', () => {
  const parseWith = (changes: Record<string, unknown>) => parseProject(JSON.stringify({ ...buildProject(), ...changes }))

  it('defaults missing layerBudgetMeters, progress and archivedResults', () => {
    const { layerBudgetMeters: _budgets, progressBySequencesHash: _progress, archivedResults: _archived, ...rest } = buildProject()
    const parsed = parseProject(JSON.stringify(rest))
    expect(parsed.layerBudgetMeters).toEqual([])
    expect(parsed.progressBySequencesHash).toEqual({})
    expect(parsed.archivedResults).toEqual({})
  })

  it('defaults missing adjustments and focus mode for older projects', () => {
    const { adjustments: _adjustments, focusMode: _focusMode, ...rest } = buildProject()
    const parsed = parseProject(JSON.stringify(rest))
    expect(parsed.adjustments).toEqual(neutralAdjustments)
    expect(parsed.focusMode).toBe(false)
  })

  it('keeps valid adjustments and focus mode', () => {
    const adjustments = { enabled: true, brightness: -10, contrast: 40, saturation: 60, whitePoint: 85, blackPoint: 5 }
    const parsed = parseWith({ adjustments, focusMode: true })
    expect(parsed.adjustments).toEqual(adjustments)
    expect(parsed.focusMode).toBe(true)
  })

  it('defaults a missing vivid colors switch to off and keeps a stored one', () => {
    const { vividColors: _vividColors, ...rest } = buildProject()
    expect(parseProject(JSON.stringify(rest)).vividColors).toBe(false)
    expect(parseWith({ vividColors: true, adjustmentsEnabledBeforeVivid: false })).toMatchObject({ vividColors: true, adjustmentsEnabledBeforeVivid: false })
  })

  it('rejects invalid vivid colors fields with an English error', () => {
    expect(() => parseWith({ vividColors: 'yes' })).toThrow('Invalid project file: vividColors is missing or invalid.')
    expect(() => parseWith({ adjustmentsEnabledBeforeVivid: 1 })).toThrow('Invalid project file: adjustmentsEnabledBeforeVivid is missing or invalid.')
  })

  it('loads projects with the former colorful suggestion switch with vivid colors off and drops the old field', () => {
    const { vividColors: _vividColors, ...rest } = buildProject()
    const parsed = parseProject(JSON.stringify({ ...rest, colorfulPalette: true }))
    expect(parsed.vividColors).toBe(false)
    expect(parsed).not.toHaveProperty('colorfulPalette')
  })

  it('rejects invalid adjustments and focus mode with English errors', () => {
    const message = 'Invalid project file: adjustments is missing or invalid.'
    expect(() => parseWith({ adjustments: 'strong' })).toThrow(message)
    expect(() => parseWith({ adjustments: { ...neutralAdjustments, enabled: 'yes' } })).toThrow(message)
    expect(() => parseWith({ adjustments: { ...neutralAdjustments, contrast: 150 } })).toThrow(message)
    expect(() => parseWith({ adjustments: { ...neutralAdjustments, saturation: Number.NaN } })).toThrow(message)
    expect(() => parseWith({ adjustments: { ...neutralAdjustments, whitePoint: 55, blackPoint: 50 } })).toThrow(message)
    expect(() => parseWith({ focusMode: 1 })).toThrow('Invalid project file: focusMode is missing or invalid.')
  })

  it('names the invalid field in a message', () => {
    expect(() => parseWith({ name: 5 })).toThrow('Invalid project file: name is missing or invalid.')
    expect(() => parseWith({ background: 'red' })).toThrow('Invalid project file: background is missing or invalid.')
    expect(() => parseWith({ crop: { left: 'a', top: 0, size: 1 } })).toThrow(/crop/)
    expect(() => parseWith({ frame: { ...buildProject().frame, pinCount: 2 } })).toThrow(/frame\.pinCount/)
    expect(() => parseWith({ frame: { ...buildProject().frame, hoopDiameterMm: 0 } })).toThrow(/frame\.hoopDiameterMm/)
    expect(() => parseWith({ numbering: { pinZeroIndex: 0, direction: 'up', firstLabel: 0 } })).toThrow(/numbering/)
    expect(() => parseWith({ threads: [{ id: 'a', name: 'Red', hex: 'red' }] })).toThrow(/threads/)
    expect(() => parseWith({ metric: 'lab' })).toThrow(/metric/)
    expect(() => parseWith({ totalBudgetMeters: -1 })).toThrow(/totalBudgetMeters/)
  })

  it('rejects an out-of-range pin in a result', () => {
    const project = buildProject()
    const badSequences = [{ start: { pin: 3, direction: 'cw' }, steps: [{ pin: -1, direction: 'cw' }] }]
    expect(() => parseWith({ result: { ...project.result, sequences: badSequences } })).toThrow(
      'Invalid project file: result.sequences is missing or invalid.',
    )
  })

  it('rejects a bad direction in a result', () => {
    const project = buildProject()
    const badSequences = [{ start: { pin: 3, direction: 'left' }, steps: [] }]
    expect(() => parseWith({ result: { ...project.result, sequences: badSequences } })).toThrow(/result\.sequences/)
  })

  it('rejects non-numeric line arrays in a result', () => {
    const project = buildProject()
    expect(() => parseWith({ result: { ...project.result, linesPerLayer: ['x'] } })).toThrow(/result\.linesPerLayer/)
  })

  it('validates archived results too', () => {
    const project = buildProject()
    const archived = { result: { ...project.result, metersPerLayer: 'x' }, threads: project.threads, frame: project.frame, archivedAt: 'x' }
    expect(() => parseWith({ archivedResults: { abc: archived } })).toThrow(/archivedResults/)
  })
})

describe('result input snapshots and stale results', () => {
  const withProgress = (project: Project): Project => ({
    ...project,
    progressBySequencesHash: { [project.result!.sequencesHash]: { position: 1, bookmarks: [], blockSize: 1, tempoMs: 800 } },
  })

  it('stores the threads and frame of the solve in the result', () => {
    const project = buildProject()
    const next = withNewResult(project, buildSolveResult(sequencesB))
    expect(next.result?.inputThreads).toEqual(project.threads)
    expect(next.result?.inputFrame).toEqual(project.frame)
  })

  it('archives with the snapshot even when threads and frame changed afterwards', () => {
    const solved = withNewResult(buildProject(), buildSolveResult(sequencesA))
    const edited = withProgress({
      ...solved,
      threads: solved.threads.slice(0, 1),
      frame: { ...solved.frame, pinCount: 100 },
    })
    const next = withNewResult(edited, buildSolveResult(sequencesB))
    const archived = next.archivedResults[solved.result!.sequencesHash]
    expect(archived.threads).toEqual(solved.threads)
    expect(archived.frame).toEqual(solved.frame)
    expect(archived.threadsMayDiffer).toBeUndefined()
  })

  it('round trips a stale result after the pin count was reduced', () => {
    const solved = withNewResult(buildProject(), buildSolveResult(sequencesA))
    const reduced = { ...solved, frame: { ...solved.frame, pinCount: 12 } }
    expect(parseProject(serializeProject(reduced))).toEqual(reduced)
  })

  it('imports an archive with fewer current threads than layers', () => {
    const base = buildProject()
    const twoLayers: LayerSequence[] = [...sequencesA, ...sequencesB]
    const legacyArchive = {
      result: { ...base.result!, sequences: twoLayers, linesPerLayer: [2, 2], metersPerLayer: [1, 1] },
      threads: base.threads.slice(0, 1),
      frame: base.frame,
      archivedAt: '2026-12-09T10:00:00.000Z',
      threadsMayDiffer: true,
    }
    const parsed = parseProject(JSON.stringify({ ...base, archivedResults: { x: legacyArchive } }))
    const archived = parsed.archivedResults.x
    expect(() => buildSpinSteps(archived.result.sequences, archived.threads, parsed.numbering, archived.frame.pinCount)).not.toThrow()
  })

  it('rejects archive pins beyond the snapshot pin count and invalid snapshots', () => {
    const solved = withNewResult(buildProject(), buildSolveResult(sequencesA))
    const archive = (result: unknown) => ({ result, threads: solved.threads, frame: solved.frame, archivedAt: 'x' })
    const outOfRange = { ...solved.result, inputFrame: { ...solved.frame, pinCount: 5 } }
    expect(() => parseProject(JSON.stringify({ ...solved, archivedResults: { x: archive(outOfRange) } }))).toThrow(/archivedResults/)
    expect(() => parseProject(JSON.stringify({ ...solved, result: { ...solved.result, inputThreads: 'x' } }))).toThrow(/result\.inputThreads/)
  })

  it('still rejects negative or fractional pins in the top-level result', () => {
    const solved = withNewResult(buildProject(), buildSolveResult(sequencesA))
    const bad = [{ start: { pin: -1, direction: 'cw' }, steps: [] }]
    expect(() => parseProject(JSON.stringify({ ...solved, result: { ...solved.result, sequences: bad } }))).toThrow(/result\.sequences/)
  })
})

describe('hashSequences', () => {
  it('is stable and 8 lowercase hex characters', () => {
    expect(hashSequences(sequencesA)).toBe(hashSequences(structuredClone(sequencesA)))
    expect(hashSequences(sequencesA)).toMatch(/^[0-9a-f]{8}$/)
  })

  it('differs when one step differs', () => {
    expect(hashSequences(sequencesA)).not.toBe(hashSequences(sequencesB))
  })
})

describe('withNewResult', () => {
  it('describes the inputs of the computation, not inputs that changed while it ran', () => {
    const solvedFrom = { ...buildProject(), result: undefined }
    const edited = { ...solvedFrom, name: 'Renamed', crop: { left: 5, top: 5, size: 50 } }
    const next = withNewResult(edited, buildSolveResult(sequencesA), solvedFrom)
    expect(next.name).toBe('Renamed')
    expect(next.crop).toEqual(edited.crop)
    expect(isResultCurrent(next)).toBe(true)
    expect(hasSecondaryInputChanged(next)).toBe(true)
    expect(hasSecondaryInputChanged({ ...next, crop: solvedFrom.crop })).toBe(false)
  })

  it('keeps old progress under old hash and starts new hash without progress', () => {
    const project = buildProject()
    const oldHash = hashSequences(sequencesA)
    const next = withNewResult(project, buildSolveResult(sequencesB))
    const newHash = hashSequences(sequencesB)

    expect(next).not.toBe(project)
    expect(next.result?.sequencesHash).toBe(newHash)
    expect(next.result?.sequences).toEqual(sequencesB)
    expect(next.progressBySequencesHash[oldHash]).toEqual(project.progressBySequencesHash[oldHash])
    expect(newHash in next.progressBySequencesHash).toBe(false)
    expect(project.result?.sequencesHash).toBe(oldHash)
    expect(Object.keys(project.progressBySequencesHash)).toEqual([oldHash])
  })

  it('archives a result that has spin progress with the current threads and frame', () => {
    const base = buildProject()
    const project = withNewResult({ ...base, result: undefined }, buildSolveResult(sequencesA))
    const withProgress = {
      ...project,
      progressBySequencesHash: { [project.result!.sequencesHash]: { position: 2, bookmarks: [], blockSize: 1, tempoMs: 800 } },
    }
    const next = withNewResult(withProgress, buildSolveResult(sequencesB))
    const archived = next.archivedResults[project.result!.sequencesHash]
    expect(archived.result).toEqual(project.result)
    expect(archived.threads).toEqual(project.threads)
    expect(archived.frame).toEqual(project.frame)
    expect(archived.threadsMayDiffer).toBeUndefined()
    expect(typeof archived.archivedAt).toBe('string')
    expect(next.progressBySequencesHash).toEqual(withProgress.progressBySequencesHash)
    expect(next.result?.sequencesHash).toBe(hashSequences(sequencesB))
  })

  it('archives a result with only bookmarks as progress', () => {
    const base = withNewResult({ ...buildProject(), result: undefined }, buildSolveResult(sequencesA))
    const hash = base.result!.sequencesHash
    const next = withNewResult(
      { ...base, progressBySequencesHash: { [hash]: { position: 0, bookmarks: [3], blockSize: 1, tempoMs: 800 } } },
      buildSolveResult(sequencesB),
    )
    expect(hash in next.archivedResults).toBe(true)
  })

  it('does not archive a result without spin progress', () => {
    const base = withNewResult({ ...buildProject(), result: undefined, progressBySequencesHash: {} }, buildSolveResult(sequencesA))
    const hash = base.result!.sequencesHash
    const untouched = withNewResult(base, buildSolveResult(sequencesB))
    expect(untouched.archivedResults).toEqual({})
    const zeroProgress = withNewResult(
      { ...base, progressBySequencesHash: { [hash]: { position: 0, bookmarks: [], blockSize: 1, tempoMs: 800 } } },
      buildSolveResult(sequencesB),
    )
    expect(zeroProgress.archivedResults).toEqual({})
  })

  it('marks an archived result whose threads were edited afterwards', () => {
    const solved = withNewResult({ ...buildProject(), result: undefined }, buildSolveResult(sequencesA))
    const { inputThreads: _threads, inputFrame: _frame, ...legacyResult } = solved.result!
    const base = { ...solved, result: legacyResult }
    const hash = base.result.sequencesHash
    const edited = {
      ...base,
      threads: base.threads.map((thread, index) => (index === 0 ? { ...thread, hex: '#123456' } : thread)),
      progressBySequencesHash: { [hash]: { position: 1, bookmarks: [], blockSize: 1, tempoMs: 800 } },
    }
    const next = withNewResult(edited, buildSolveResult(sequencesB))
    expect(next.archivedResults[hash].threadsMayDiffer).toBe(true)
    expect(next.archivedResults[hash].threads).toEqual(edited.threads)
  })

  it('keeps archived results across serialize and parse and across further recomputes', () => {
    const base = withNewResult({ ...buildProject(), result: undefined }, buildSolveResult(sequencesA))
    const hash = base.result!.sequencesHash
    const archivedOnce = withNewResult(
      { ...base, progressBySequencesHash: { [hash]: { position: 1, bookmarks: [], blockSize: 1, tempoMs: 800 } } },
      buildSolveResult(sequencesB),
    )
    expect(parseProject(serializeProject(archivedOnce))).toEqual(archivedOnce)
    const again = withNewResult(archivedOnce, buildSolveResult(sequencesA))
    expect(hash in again.archivedResults).toBe(true)
  })

  it('does not persist stoppedBecause', () => {
    const next = withNewResult(buildProject(), buildSolveResult(sequencesB))
    expect(next.result).not.toHaveProperty('stoppedBecause')
  })
})

describe('isResultCurrent', () => {
  const current = () => withNewResult(buildProject(), buildSolveResult(sequencesB))

  it('is current when nothing changed and survives a parse round trip', () => {
    const project = current()
    expect(isResultCurrent(project)).toBe(true)
    expect(isResultCurrent(parseProject(serializeProject(project)))).toBe(true)
  })

  it('is not current without a result or without a fingerprint', () => {
    expect(isResultCurrent({ ...buildProject(), result: undefined })).toBe(false)
    const { inputFingerprint: _dropped, ...legacyResult } = current().result!
    expect(isResultCurrent({ ...current(), result: legacyResult })).toBe(false)
  })

  it('is not current after reordering threads', () => {
    const project = current()
    expect(isResultCurrent({ ...project, threads: project.threads.slice().reverse() })).toBe(false)
  })

  it('is not current after recoloring a thread', () => {
    const project = current()
    const threads = project.threads.map((thread, index) => (index === 0 ? { ...thread, hex: '#123456' } : thread))
    expect(isResultCurrent({ ...project, threads })).toBe(false)
  })

  it('is not current after a frame or background change', () => {
    const project = current()
    expect(isResultCurrent({ ...project, frame: { ...project.frame, pinCount: project.frame.pinCount + 1 } })).toBe(false)
    expect(isResultCurrent({ ...project, background: '#FFFFFF' })).toBe(false)
  })

  it('stays current after a numbering change', () => {
    const project = current()
    expect(isResultCurrent({ ...project, numbering: { ...project.numbering, pinZeroIndex: 5 } })).toBe(true)
  })
})

describe('hasSecondaryInputChanged', () => {
  const current = () => withNewResult(buildProject(), buildSolveResult(sequencesB))

  it('is false right after computing and after a parse round trip', () => {
    expect(hasSecondaryInputChanged(current())).toBe(false)
    expect(hasSecondaryInputChanged(parseProject(serializeProject(current())))).toBe(false)
  })

  it('is false without a result or for legacy results without the fingerprint', () => {
    expect(hasSecondaryInputChanged({ ...buildProject(), result: undefined })).toBe(false)
    const { secondaryInputFingerprint: _dropped, ...legacyResult } = current().result!
    expect(hasSecondaryInputChanged({ ...current(), result: legacyResult })).toBe(false)
  })

  it('detects crop, mask, metric and budget changes', () => {
    const project = current()
    expect(hasSecondaryInputChanged({ ...project, crop: { ...project.crop, size: project.crop.size + 1 } })).toBe(true)
    expect(hasSecondaryInputChanged({ ...project, weightsPng: `${project.weightsPng}x` })).toBe(true)
    expect(hasSecondaryInputChanged({ ...project, metric: project.metric === 'oklab' ? 'linearRgb' : 'oklab' })).toBe(true)
    expect(hasSecondaryInputChanged({ ...project, totalBudgetMeters: project.totalBudgetMeters + 1 })).toBe(true)
    expect(hasSecondaryInputChanged({ ...project, layerBudgetMeters: [123] })).toBe(true)
  })

  it('detects enabled adjustments and focus mode changes', () => {
    const project = current()
    expect(hasSecondaryInputChanged({ ...project, adjustments: { ...neutralAdjustments, enabled: true, whitePoint: 90 } })).toBe(true)
    expect(hasSecondaryInputChanged({ ...project, focusMode: true })).toBe(true)
  })

  it('ignores disabled or neutral adjustments and missing optional fields', () => {
    const project = current()
    expect(hasSecondaryInputChanged({ ...project, adjustments: { ...neutralAdjustments, whitePoint: 90 } })).toBe(false)
    expect(hasSecondaryInputChanged({ ...project, adjustments: { ...neutralAdjustments, enabled: true } })).toBe(false)
    const { adjustments: _adjustments, focusMode: _focusMode, ...legacy } = project
    expect(hasSecondaryInputChanged(legacy)).toBe(false)
  })

  it('does not flag name or numbering changes', () => {
    const project = current()
    expect(hasSecondaryInputChanged({ ...project, name: 'Other' })).toBe(false)
  })

  it('rejects an invalid stored fingerprint', () => {
    const project = current()
    const broken = { ...project, result: { ...project.result!, secondaryInputFingerprint: 5 } }
    expect(() => parseProject(JSON.stringify(broken))).toThrow(/secondaryInputFingerprint/)
  })
})

describe('thread length after computing', () => {
  const fullSequences: LayerSequence[] = [
    {
      start: { pin: 3, direction: 'cw' },
      steps: [
        { pin: 40, direction: 'ccw' },
        { pin: 90, direction: 'cw' },
        { pin: 160, direction: 'cw' },
      ],
    },
    {
      start: { pin: 100, direction: 'cw' },
      steps: [
        { pin: 200, direction: 'cw' },
        { pin: 20, direction: 'ccw' },
      ],
    },
  ]
  const lineOrder = [0, 1, 0, 1, 0]
  const fullSolve = (): SolveResult => ({
    sequences: fullSequences,
    linesPerLayer: [3, 2],
    metersPerLayer: [1.2, 0.8],
    meanCoverage: 0.3,
    lineOrder,
    stoppedBecause: 'budget',
  })
  const frame = buildProject().frame
  const weights = new Float32Array(frame.simResolution * frame.simResolution).fill(1)
  const solvedProject = (): Project =>
    withNewResult({ ...buildProject(), result: undefined, progressBySequencesHash: {} }, fullSolve())
  const firstThreeLinesMeters =
    (segmentLengthMm(fullSequences[0].start, fullSequences[0].steps[0], frame) +
      segmentLengthMm(fullSequences[1].start, fullSequences[1].steps[0], frame) +
      segmentLengthMm(fullSequences[0].steps[0], fullSequences[0].steps[1], frame)) /
      1000 +
    0.001
  const shorterSequences: LayerSequence[] = [
    { start: fullSequences[0].start, steps: fullSequences[0].steps.slice(0, 2) },
    { start: fullSequences[1].start, steps: fullSequences[1].steps.slice(0, 1) },
  ]

  it('stores the full solve next to the active sequences after computing', () => {
    const result = solvedProject().result!
    expect(result.sequences).toEqual(fullSequences)
    expect(result.fullSequences).toEqual(fullSequences)
    expect(result.lineOrder).toEqual(lineOrder)
    expect(result.fullMeters).toBe(truncateResult({ sequences: fullSequences, lineOrder }, Infinity, frame).totalMeters)
    expect(fullSolveOf(result)).toEqual({ sequences: fullSequences, lineOrder })
  })

  it('activates a shorter prefix and keeps the full solve and the input snapshot', () => {
    const solved = solvedProject()
    const shorter = withThreadLength(solved, firstThreeLinesMeters, weights)
    const result = shorter.result!
    expect(result.sequences).toEqual(shorterSequences)
    expect(result.linesPerLayer).toEqual([2, 1])
    expect(result.metersPerLayer.reduce((sum, meters) => sum + meters, 0)).toBeLessThanOrEqual(firstThreeLinesMeters)
    expect(result.sequencesHash).toBe(hashSequences(shorterSequences))
    expect(result.meanCoverage).toBe(meanCoverageOf(shorterSequences, frame, weights))
    expect(result.fullSequences).toEqual(fullSequences)
    expect(result.lineOrder).toEqual(lineOrder)
    expect(result.fullMeters).toBe(solved.result!.fullMeters)
    expect(result.inputFingerprint).toBe(solved.result!.inputFingerprint)
    expect(result.secondaryInputFingerprint).toBe(solved.result!.secondaryInputFingerprint)
    expect(result.inputThreads).toEqual(solved.result!.inputThreads)
    expect(result.inputFrame).toEqual(solved.result!.inputFrame)
    expect(isResultCurrent(shorter)).toBe(true)
    expect(hasSecondaryInputChanged(shorter)).toBe(false)
  })

  it('archives a sequence with stringing progress and brings its progress back at full length', () => {
    const solved = solvedProject()
    const fullHash = solved.result!.sequencesHash
    const withProgress = { ...solved, progressBySequencesHash: { [fullHash]: { position: 2, bookmarks: [], blockSize: 1, tempoMs: 800 } } }
    const shorter = withThreadLength(withProgress, firstThreeLinesMeters, weights)
    expect(shorter.archivedResults[fullHash].result.sequences).toEqual(fullSequences)
    expect(shorter.progressBySequencesHash[fullHash].position).toBe(2)
    const restored = withThreadLength(shorter, Infinity, weights)
    expect(restored.result!.sequencesHash).toBe(fullHash)
    expect(restored.result!.sequences).toEqual(fullSequences)
    expect(restored.result!.linesPerLayer).toEqual([3, 2])
    expect(restored.progressBySequencesHash[fullHash].position).toBe(2)
  })

  it('does not archive a shorter sequence without progress', () => {
    const shorter = withThreadLength(solvedProject(), firstThreeLinesMeters, weights)
    expect(withThreadLength(shorter, Infinity, weights).archivedResults).toEqual({})
  })

  it('leaves results without a stored full solve unchanged', () => {
    const legacy = buildProject()
    expect(fullSolveOf(legacy.result!)).toBeUndefined()
    expect(withThreadLength(legacy, 1, weights)).toBe(legacy)
    const empty = { ...buildProject(), result: undefined }
    expect(withThreadLength(empty, 1, weights)).toBe(empty)
  })

  it('round trips the full solve through serialize and parse', () => {
    const shorter = withThreadLength(solvedProject(), firstThreeLinesMeters, weights)
    expect(parseProject(serializeProject(shorter))).toEqual(shorter)
  })

  it('rejects an inconsistent full solve with English errors', () => {
    const result = withThreadLength(solvedProject(), firstThreeLinesMeters, weights).result!
    const parseResult = (changes: Record<string, unknown>) =>
      parseProject(JSON.stringify({ ...buildProject(), result: { ...result, ...changes } }))
    const lineOrderMessage = 'Invalid project file: result.lineOrder is missing or invalid.'
    const fullSequencesMessage = 'Invalid project file: result.fullSequences is missing or invalid.'
    expect(() => parseResult({ fullSequences: undefined })).toThrow(fullSequencesMessage)
    expect(() => parseResult({ lineOrder: undefined })).toThrow(lineOrderMessage)
    expect(() => parseResult({ lineOrder: [0, 0, 0, 1, 0] })).toThrow(lineOrderMessage)
    expect(() => parseResult({ lineOrder: [0, 1, 0, 1, 2] })).toThrow(lineOrderMessage)
    expect(() => parseResult({ lineOrder: [0, 1, 0, 1, 0.5] })).toThrow(lineOrderMessage)
    expect(() => parseResult({ lineOrder: 'x' })).toThrow(lineOrderMessage)
    const badPin = [fullSequences[0], { ...fullSequences[1], steps: [{ pin: -4, direction: 'cw' }, fullSequences[1].steps[1]] }]
    expect(() => parseResult({ fullSequences: badPin })).toThrow(fullSequencesMessage)
    expect(() => parseResult({ sequences: [shorterSequences[0], { start: { pin: 101, direction: 'cw' }, steps: [] }] })).toThrow(fullSequencesMessage)
    expect(() => parseResult({ sequences: [{ ...shorterSequences[0], steps: [{ pin: 41, direction: 'ccw' }] }, shorterSequences[1]] })).toThrow(fullSequencesMessage)
    expect(() => parseResult({ fullMeters: -1 })).toThrow('Invalid project file: result.fullMeters is missing or invalid.')
    expect(() => parseResult({ fullMeters: 'long' })).toThrow('Invalid project file: result.fullMeters is missing or invalid.')
    const archived = { result: { ...result, lineOrder: [1] }, threads: buildProject().threads, frame, archivedAt: 'x' }
    expect(() => parseProject(JSON.stringify({ ...buildProject(), archivedResults: { abc: archived } }))).toThrow(
      'Invalid project file: archivedResults.result.lineOrder is missing or invalid.',
    )
  })
})

describe('portrait prep fields', () => {
  const maskPng = 'data:image/png;base64,MASK'
  const activePrep = { ...defaultPortraitPrep, enabled: true }
  const parseWith = (changes: Record<string, unknown>) => parseProject(JSON.stringify({ ...buildProject(), ...changes }))

  it('defaults a missing portrait prep to switched off and keeps a missing mask missing', () => {
    const { portraitPrep: _dropped, ...legacy } = buildProject()
    const parsed = parseProject(JSON.stringify(legacy))
    expect(parsed.portraitPrep).toEqual(defaultPortraitPrep)
    expect('subjectMaskPng' in parsed).toBe(false)
  })

  it('keeps the subject mask and prep settings through export and import', () => {
    const project = { ...buildProject(), subjectMaskPng: maskPng, portraitPrep: { ...activePrep, preset: 'animal' as const, backgroundGray: 90 } }
    expect(parseProject(serializeProject(project))).toEqual(project)
  })

  it('rejects invalid prep settings', () => {
    expect(() => parseWith({ portraitPrep: { ...activePrep, preset: 'robot' } })).toThrow(/portraitPrep/)
    expect(() => parseWith({ portraitPrep: { ...activePrep, backgroundGray: 300 } })).toThrow(/portraitPrep/)
    expect(() => parseWith({ portraitPrep: { ...activePrep, smoothing: 'max' } })).toThrow(/portraitPrep/)
    expect(() => parseWith({ portraitPrep: { ...activePrep, enabled: 'yes' } })).toThrow(/portraitPrep/)
    expect(() => parseWith({ portraitPrep: { ...activePrep, outlineStrength: Number.NaN } })).toThrow(/portraitPrep/)
  })

  it('rejects a subject mask that is not a PNG data URL', () => {
    expect(() => parseWith({ subjectMaskPng: 42 })).toThrow(/subjectMaskPng/)
    expect(() => parseWith({ subjectMaskPng: 'https://example.com/mask.png' })).toThrow(/subjectMaskPng/)
  })

  it('is active only when switched on and a mask exists', () => {
    expect(isPortraitPrepActive({ ...buildProject(), portraitPrep: activePrep, subjectMaskPng: maskPng })).toBe(true)
    expect(isPortraitPrepActive({ ...buildProject(), portraitPrep: activePrep })).toBe(false)
    expect(isPortraitPrepActive({ ...buildProject(), subjectMaskPng: maskPng })).toBe(false)
  })

  it('leaves the secondary fingerprint of legacy and inactive projects unchanged', () => {
    const { portraitPrep: _dropped, ...legacy } = buildProject()
    const reference = secondaryInputFingerprint(legacy)
    expect(secondaryInputFingerprint(buildProject())).toBe(reference)
    expect(secondaryInputFingerprint({ ...buildProject(), subjectMaskPng: maskPng })).toBe(reference)
    expect(secondaryInputFingerprint({ ...buildProject(), portraitPrep: { ...defaultPortraitPrep, backgroundGray: 20 } })).toBe(reference)
  })

  it('marks the result outdated when the active prep or its mask changes', () => {
    const solved = withNewResult({ ...buildProject(), portraitPrep: activePrep, subjectMaskPng: maskPng }, buildSolveResult(sequencesB))
    expect(hasSecondaryInputChanged(solved)).toBe(false)
    expect(hasSecondaryInputChanged({ ...solved, portraitPrep: { ...activePrep, backgroundGray: 120 } })).toBe(true)
    expect(hasSecondaryInputChanged({ ...solved, subjectMaskPng: `${maskPng}X` })).toBe(true)
    expect(hasSecondaryInputChanged({ ...solved, portraitPrep: { ...activePrep, enabled: false } })).toBe(true)
    expect(hasSecondaryInputChanged({ ...solved, portraitPrep: { ...activePrep, markSubjectImportant: false } })).toBe(false)
  })

  it('flags a result computed before the prep was switched on', () => {
    const solved = withNewResult({ ...buildProject(), subjectMaskPng: maskPng }, buildSolveResult(sequencesB))
    expect(hasSecondaryInputChanged({ ...solved, portraitPrep: activePrep })).toBe(true)
  })

  it('keeps the recorded brush strokes and mark key, loads files without them and rejects broken ones', () => {
    const png = 'data:image/png;base64,AAAA'
    const project = { ...buildProject(), paintedMaskPng: png, subjectMarkKey: 'key' }
    expect(parseProject(JSON.stringify(project))).toMatchObject({ paintedMaskPng: png, subjectMarkKey: 'key' })
    const older = parseProject(JSON.stringify(buildProject()))
    expect(older.paintedMaskPng).toBeUndefined()
    expect(older.subjectMarkKey).toBeUndefined()
    expect(() => parseProject(JSON.stringify({ ...project, paintedMaskPng: 'x' }))).toThrow(/paintedMaskPng/)
    expect(() => parseProject(JSON.stringify({ ...project, subjectMarkKey: 4 }))).toThrow(/subjectMarkKey/)
  })

  it('does not mark a result as outdated because of the recorded strokes', () => {
    const project = buildProject()
    expect(secondaryInputFingerprint({ ...project, paintedMaskPng: 'data:image/png;base64,AAAA', subjectMarkKey: 'key' })).toBe(secondaryInputFingerprint(project))
  })
})

describe('solver engine', () => {
  const withoutEngine = () => {
    const { engine: _engine, ...rest } = buildProject()
    return rest
  }

  it('parses old projects without an engine as layered', () => {
    const parsed = parseProject(JSON.stringify(withoutEngine()))
    expect(parsed.engine).toBe('layered')
    expect(projectEngine(withoutEngine() as Project)).toBe('layered')
  })

  it('keeps classic through a round trip and rejects unknown engines', () => {
    const classic = withEngine(buildProject(), 'classic')
    expect(parseProject(serializeProject(classic))).toEqual(classic)
    expect(() => parseProject(JSON.stringify({ ...buildProject(), engine: 'fancy' }))).toThrow('engine')
  })

  it('leaves the result fingerprint of layered projects unchanged and marks results outdated after switching', () => {
    const legacy = withoutEngine() as Project
    expect(resultInputFingerprint(buildProject())).toBe(resultInputFingerprint(legacy))
    const solved = withNewResult({ ...buildProject(), threads: [defaultThreadLibrary[1]], background: '#FFFFFF', layerBudgetMeters: [] }, buildSolveResult(sequencesB))
    expect(isResultCurrent(solved)).toBe(true)
    expect(isResultCurrent({ ...solved, engine: 'classic' })).toBe(false)
  })

  it('switching to classic fixes one black thread on white and keeps the color palette for later', () => {
    const project = buildProject()
    const classic = withEngine(project, 'classic')
    expect(classic.engine).toBe('classic')
    expect(classic.threads).toEqual([{ id: 'schwarz', name: 'Black', hex: '#151515' }])
    expect(classic.background).toBe('#FFFFFF')
    expect(classic.layerBudgetMeters).toEqual([])
    expect(classic.layeredPalette).toEqual({ threads: project.threads, background: project.background, layerBudgetMeters: project.layerBudgetMeters })
  })

  it('switching back restores the previous palette', () => {
    const project = buildProject()
    const restored = withEngine(withEngine(project, 'classic'), 'layered')
    expect(restored.engine).toBe('layered')
    expect(restored.threads).toEqual(project.threads)
    expect(restored.background).toBe(project.background)
    expect(restored.layerBudgetMeters).toEqual(project.layerBudgetMeters)
    expect(restored.layeredPalette).toBeUndefined()
  })

  it('does nothing when the engine stays the same', () => {
    const classic = withEngine(buildProject(), 'classic')
    expect(withEngine(classic, 'classic')).toBe(classic)
  })

  it('rejects an invalid stored palette', () => {
    const classic = withEngine(buildProject(), 'classic')
    expect(() => parseProject(JSON.stringify({ ...classic, layeredPalette: { threads: 'x', background: '#FFFFFF' } }))).toThrow('layeredPalette')
  })
})

describe('extending the thread', () => {
  const full: LayerSequence[] = [
    { start: { pin: 3, direction: 'cw' }, steps: [{ pin: 10, direction: 'ccw' }, { pin: 20, direction: 'cw' }, { pin: 30, direction: 'cw' }] },
    { start: { pin: 7, direction: 'cw' }, steps: [{ pin: 40, direction: 'cw' }] },
  ]
  const solvedTwoLayers = () =>
    withNewResult(
      { ...buildProject(), threads: defaultThreadLibrary.slice(0, 2), layerBudgetMeters: [] },
      { sequences: full, linesPerLayer: [3, 1], metersPerLayer: [1, 1], meanCoverage: 0.3, lineOrder: [0, 1, 0, 0], stoppedBecause: 'budget' },
    )

  it('uses the full result as resume lines', () => {
    expect(activeLines(solvedTwoLayers().result!)).toEqual({ sequences: full, lineOrder: [0, 1, 0, 0] })
  })

  it('uses only the active part of a shortened result', () => {
    const project = solvedTwoLayers()
    const first = segmentLengthMm(full[0].start, full[0].steps[0], project.frame) / 1000
    const second = segmentLengthMm(full[1].start, full[1].steps[0], project.frame) / 1000
    const shortened = withThreadLength(project, first + second + 1e-9, new Float32Array(project.frame.simResolution ** 2))
    expect(activeLines(shortened.result!)).toEqual({
      sequences: [{ start: full[0].start, steps: full[0].steps.slice(0, 1) }, full[1]],
      lineOrder: [0, 1],
    })
  })

  it('has no resume lines for old results without the full solve', () => {
    expect(activeLines(buildProject().result!)).toBeUndefined()
  })

  it('adds the extra meters to the thread length in use', () => {
    const project = { ...solvedTwoLayers(), result: { ...solvedTwoLayers().result!, metersPerLayer: [1200.4, 799.3] } }
    expect(extendedTarget(project, 500)).toBe(2500)
  })
})

describe('vivid colors', () => {
  const adjusted = (changes: Partial<NonNullable<Project['adjustments']>>): Project => ({ ...buildProject(), adjustments: { ...neutralAdjustments, ...changes } })

  it('is off for projects without the field', () => {
    const { vividColors: _vividColors, ...rest } = buildProject()
    expect(projectVividColors(rest)).toBe(false)
  })

  it('switching on raises a neutral saturation to +100 and enables the adjustments', () => {
    const vivid = withVividColors(adjusted({ whitePoint: 90 }), true)
    expect(vivid.vividColors).toBe(true)
    expect(vivid.adjustments).toEqual({ ...neutralAdjustments, whitePoint: 90, enabled: true, saturation: 100 })
  })

  it.each([false, true])('switching off again restores saturation 0 and adjustments enabled = %s', (enabled) => {
    const project = adjusted({ enabled })
    expect(withVividColors(withVividColors(project, true), false)).toEqual(project)
  })

  it('works for old projects without stored adjustments', () => {
    const { adjustments: _adjustments, ...rest } = buildProject()
    const vivid = withVividColors(rest, true)
    expect(vivid.adjustments).toEqual({ ...neutralAdjustments, enabled: true, saturation: 100 })
    expect(withVividColors(vivid, false).adjustments).toEqual(neutralAdjustments)
  })

  it.each([40, -30, 100])('leaves a saturation of %i chosen by the user alone in both directions', (saturation) => {
    const project = adjusted({ enabled: true, saturation })
    const vivid = withVividColors(project, true)
    expect(vivid.adjustments).toEqual(project.adjustments)
    expect(withVividColors(vivid, false).adjustments).toEqual(project.adjustments)
  })

  it('keeps a saturation that was changed while vivid colors were on', () => {
    const vivid = withVividColors(adjusted({}), true)
    const edited = { ...vivid, adjustments: { ...vivid.adjustments!, saturation: 60 } }
    const off = withVividColors(edited, false)
    expect(off.adjustments).toEqual(edited.adjustments)
    expect(off.adjustmentsEnabledBeforeVivid).toBeUndefined()
  })

  it('does not enable adjustments again that were switched off while vivid colors were on', () => {
    const vivid = withVividColors(adjusted({ enabled: true }), true)
    const off = withVividColors({ ...vivid, adjustments: { ...vivid.adjustments!, enabled: false } }, false)
    expect(off.adjustments).toEqual(neutralAdjustments)
  })

  it('does nothing when the switch already has that state', () => {
    const vivid = withVividColors(adjusted({}), true)
    expect(withVividColors(vivid, true)).toBe(vivid)
  })

  it('survives a save and load round trip including the state to restore', () => {
    const project = adjusted({})
    const loaded = parseProject(serializeProject(withVividColors(project, true)))
    expect(withVividColors(loaded, false)).toEqual(project)
  })

  it('uses color weight 15 only for layered OKLab projects with vivid colors', () => {
    const vivid = { ...buildProject(), vividColors: true }
    expect(projectChromaWeight(vivid)).toBe(15)
    expect(projectChromaWeight(buildProject())).toBeUndefined()
    expect(projectChromaWeight({ ...vivid, metric: 'linearRgb' })).toBeUndefined()
    expect(projectChromaWeight({ ...vivid, engine: 'classic' })).toBeUndefined()
  })

  it('marks results as outdated after toggling, in both directions', () => {
    const plain = withNewResult(buildProject(), buildSolveResult(sequencesB))
    const vivid = withNewResult({ ...buildProject(), vividColors: true }, buildSolveResult(sequencesB))
    expect(hasSecondaryInputChanged(vivid)).toBe(false)
    expect(hasSecondaryInputChanged({ ...plain, vividColors: true })).toBe(true)
    expect(hasSecondaryInputChanged({ ...vivid, vividColors: false })).toBe(true)
  })

  it('keeps the fingerprint of projects without vivid colors', () => {
    const { vividColors: _vividColors, ...rest } = buildProject()
    expect(secondaryInputFingerprint(buildProject())).toBe(secondaryInputFingerprint(rest))
  })
})
