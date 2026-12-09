import { describe, expect, it } from 'vitest'
import { defaultErrorMetric, type LayerSequence } from '../../src/engine/types.ts'
import { defaultPinNumbering } from '../../src/domain/pinNumbering.ts'
import { defaultThreadLibrary } from '../../src/domain/threadLibrary.ts'
import type { SolveResult } from '../../src/engine/solver.ts'
import {
  hashSequences,
  isResultCurrent,
  parseProject,
  serializeProject,
  withNewResult,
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
  stoppedBecause: 'noGain',
})

const buildProject = (): Project => ({
  schemaVersion: 1,
  id: 'p1',
  name: 'Testprojekt',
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
})

describe('project serialization', () => {
  it('serialize/parse round trip is lossless', () => {
    const project = buildProject()
    expect(parseProject(serializeProject(project))).toEqual(project)
  })

  it('parse rejects schemaVersion 2 with readable German error', () => {
    const json = JSON.stringify({ ...buildProject(), schemaVersion: 2 })
    expect(() => parseProject(json)).toThrow('Unbekannte Projektversion 2 – diese App kann nur Version 1 lesen.')
  })

  it('parse rejects non-JSON and missing schemaVersion with German errors', () => {
    expect(() => parseProject('kein json')).toThrow(/Projektdatei/)
    expect(() => parseProject('{"id":"x"}')).toThrow(/Projektversion/)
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
