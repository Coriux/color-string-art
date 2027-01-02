import type { ErrorMetric, FrameConfig, LayerSequence, SolverEngine, Thread } from '../engine/types.ts'
import type { ResumeLines, SolveResult } from '../engine/solver.ts'
import type { PinNumbering } from './pinNumbering.ts'
import { adjustmentLimits, areAdjustmentsValid, isNeutralAdjustments, neutralAdjustments } from './imageAdjustments.ts'
import type { ImageAdjustments } from './imageAdjustments.ts'
import { defaultPortraitPrep, portraitPresetIds, portraitPrepLimits, smoothingLevels } from './portraitPrep.ts'
import type { PortraitPrepSettings } from './portraitPrep.ts'
import { meanCoverageOf, vividChromaWeight } from '../engine/layerStack.ts'
import { truncateResult } from './threadLength.ts'
import { classicBackground, classicThread } from './threadLibrary.ts'
import type { FullSolve } from './threadLength.ts'

export interface SpinProgress {
  position: number
  bookmarks: number[]
  blockSize: number
  tempoMs: number
}

export interface ProjectResult {
  sequences: LayerSequence[]
  linesPerLayer: number[]
  metersPerLayer: number[]
  meanCoverage: number
  sequencesHash: string
  fullSequences?: LayerSequence[]
  lineOrder?: number[]
  fullMeters?: number
  inputFingerprint?: string
  secondaryInputFingerprint?: string
  inputThreads?: Thread[]
  inputFrame?: FrameConfig
}

export interface ArchivedResult {
  result: ProjectResult
  threads: Thread[]
  frame: FrameConfig
  archivedAt: string
  threadsMayDiffer?: boolean
}

export interface LayeredPalette {
  threads: Thread[]
  background: string
  layerBudgetMeters: (number | undefined)[]
}

export interface Project {
  schemaVersion: 1
  id: string
  name: string
  createdAt: string
  sourceImageDataUrl: string
  crop: { left: number; top: number; size: number }
  weightsPng: string
  frame: FrameConfig
  background: string
  numbering: PinNumbering
  threads: Thread[]
  metric: ErrorMetric
  totalBudgetMeters: number
  layerBudgetMeters: (number | undefined)[]
  adjustments?: ImageAdjustments
  focusMode?: boolean
  vividColors?: boolean
  adjustmentsEnabledBeforeVivid?: boolean
  subjectMaskPng?: string
  portraitPrep?: PortraitPrepSettings
  paintedMaskPng?: string
  subjectMarkKey?: string
  engine?: SolverEngine
  layeredPalette?: LayeredPalette
  result?: ProjectResult
  progressBySequencesHash: Record<string, SpinProgress>
  archivedResults: Record<string, ArchivedResult>
}

const supportedSchemaVersion = 1
const fnvOffsetBasis = 0x811c9dc5
const fnvPrime = 0x01000193

const fnv1a = (text: string): string => {
  let hash = fnvOffsetBasis
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, fnvPrime) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

export const hashText = (text: string): string => fnv1a(text)

export const hashSequences = (sequences: LayerSequence[]): string => fnv1a(JSON.stringify(sequences))

export const projectEngine = (project: Project): SolverEngine => project.engine ?? 'layered'

export const resultInputFingerprint = (project: Project): string =>
  fnv1a(
    JSON.stringify({
      threads: project.threads.map(({ id, hex }) => ({ id, hex })),
      background: project.background,
      frame: project.frame,
      ...(projectEngine(project) === 'classic' ? { engine: 'classic' } : {}),
    }),
  )

export const withEngine = (project: Project, engine: SolverEngine): Project => {
  if (projectEngine(project) === engine) return project
  if (engine === 'classic') {
    return {
      ...project,
      engine,
      layeredPalette: { threads: project.threads, background: project.background, layerBudgetMeters: project.layerBudgetMeters },
      threads: [{ ...classicThread }],
      background: classicBackground,
      layerBudgetMeters: [],
    }
  }
  const { layeredPalette, ...rest } = project
  return {
    ...rest,
    engine,
    threads: layeredPalette?.threads ?? [],
    background: layeredPalette?.background ?? project.background,
    layerBudgetMeters: layeredPalette?.layerBudgetMeters ?? [],
  }
}

export const projectAdjustments = (project: Project): ImageAdjustments => project.adjustments ?? neutralAdjustments

export const projectFocusMode = (project: Project): boolean => project.focusMode === true

export const projectVividColors = (project: Project): boolean => project.vividColors === true

export const projectChromaWeight = (project: Project): number | undefined =>
  projectVividColors(project) && projectEngine(project) === 'layered' && project.metric === 'oklab' ? vividChromaWeight : undefined

const vividSaturation = adjustmentLimits.saturation.max

export const withVividColors = (project: Project, vividColors: boolean): Project => {
  if (projectVividColors(project) === vividColors) return project
  const { adjustmentsEnabledBeforeVivid, ...rest } = project
  const adjustments = projectAdjustments(project)
  if (vividColors) {
    if (adjustments.saturation !== neutralAdjustments.saturation) return { ...rest, vividColors }
    return {
      ...rest,
      vividColors,
      adjustmentsEnabledBeforeVivid: adjustments.enabled,
      adjustments: { ...adjustments, enabled: true, saturation: vividSaturation },
    }
  }
  if (adjustmentsEnabledBeforeVivid === undefined || adjustments.saturation !== vividSaturation) return { ...rest, vividColors }
  return {
    ...rest,
    vividColors,
    adjustments: {
      ...adjustments,
      enabled: adjustments.enabled && adjustmentsEnabledBeforeVivid,
      saturation: neutralAdjustments.saturation,
    },
  }
}

export const projectPortraitPrep = (project: Project): PortraitPrepSettings => project.portraitPrep ?? defaultPortraitPrep

export const isPortraitPrepActive = (project: Project): boolean => projectPortraitPrep(project).enabled && project.subjectMaskPng !== undefined

const portraitPrepFingerprintFields = (project: Project): Record<string, unknown> => {
  if (!isPortraitPrepActive(project)) return {}
  const { markSubjectImportant: _markSubjectImportant, ...prep } = projectPortraitPrep(project)
  return { portraitPrep: prep, subjectMask: fnv1a(project.subjectMaskPng ?? '') }
}

export const secondaryInputFingerprint = (project: Project): string => {
  const adjustments = projectAdjustments(project)
  const chromaWeight = projectChromaWeight(project)
  return fnv1a(
    JSON.stringify({
      crop: project.crop,
      weightsPng: project.weightsPng,
      metric: project.metric,
      totalBudgetMeters: project.totalBudgetMeters,
      layerBudgetMeters: project.threads.map((_, layer) => project.layerBudgetMeters[layer] ?? null),
      ...(isNeutralAdjustments(adjustments) ? {} : { adjustments }),
      ...(projectFocusMode(project) ? { focusMode: true } : {}),
      ...(chromaWeight === undefined ? {} : { chromaWeight }),
      ...portraitPrepFingerprintFields(project),
    }),
  )
}

export const hasSecondaryInputChanged = (project: Project): boolean =>
  project.result?.secondaryInputFingerprint !== undefined &&
  project.result.secondaryInputFingerprint !== secondaryInputFingerprint(project)

export const isResultCurrent = (project: Project): boolean =>
  project.result !== undefined && project.result.inputFingerprint === resultInputFingerprint(project)

export const serializeProject = (project: Project): string => JSON.stringify(project)

const invalidField = (field: string): Error => new Error(`Invalid project file: ${field} is missing or invalid.`)

type JsonObject = Record<string, unknown>

const isObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value)
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isPositiveNumber = (value: unknown): value is number => isFiniteNumber(value) && value > 0
const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const isHexColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)
const isDirection = (value: unknown): boolean => value === 'cw' || value === 'ccw'
const isNumberArray = (value: unknown): boolean => Array.isArray(value) && value.every(isFiniteNumber)
const isErrorMetric = (value: unknown): boolean => value === 'linearRgb' || value === 'oklab'

const requireField = (condition: boolean, field: string): void => {
  if (!condition) throw invalidField(field)
}

const validateStep = (step: unknown, pinCount: number | undefined): boolean =>
  isObject(step) &&
  Number.isInteger(step.pin) &&
  (step.pin as number) >= 0 &&
  (pinCount === undefined || (step.pin as number) < pinCount) &&
  isDirection(step.direction)

const validateSequences = (sequences: unknown, pinCount: number | undefined): boolean =>
  Array.isArray(sequences) &&
  sequences.every(
    (sequence) =>
      isObject(sequence) &&
      validateStep(sequence.start, pinCount) &&
      Array.isArray(sequence.steps) &&
      sequence.steps.every((step) => validateStep(step, pinCount)),
  )

const validateFrame = (frame: unknown, prefix: string): FrameConfig => {
  requireField(isObject(frame), prefix)
  const fields = frame as JsonObject
  requireField(Number.isInteger(fields.pinCount) && (fields.pinCount as number) >= 3, `${prefix}.pinCount`)
  for (const key of ['hoopDiameterMm', 'nailDiameterMm', 'threadDiameterMm', 'minPinGap', 'simResolution']) {
    requireField(isPositiveNumber(fields[key]), `${prefix}.${key}`)
  }
  return fields as unknown as FrameConfig
}

const validateThreads = (threads: unknown, prefix: string): Thread[] => {
  requireField(
    Array.isArray(threads) && threads.every((thread) => isObject(thread) && isNonEmptyString(thread.id) && typeof thread.name === 'string' && isHexColor(thread.hex)),
    prefix,
  )
  return threads as Thread[]
}

const isPrefixOf = (active: LayerSequence, full: LayerSequence): boolean =>
  active.start.pin === full.start.pin &&
  active.start.direction === full.start.direction &&
  active.steps.length <= full.steps.length &&
  active.steps.every((step, index) => step.pin === full.steps[index].pin && step.direction === full.steps[index].direction)

const isLineOrderOf = (lineOrder: unknown, fullSequences: LayerSequence[]): boolean => {
  if (!Array.isArray(lineOrder)) return false
  const counts = new Array<number>(fullSequences.length).fill(0)
  for (const layer of lineOrder) {
    if (!Number.isInteger(layer) || layer < 0 || layer >= fullSequences.length) return false
    counts[layer]++
  }
  return counts.every((count, layer) => count === fullSequences[layer].steps.length)
}

const validateFullSolve = (fields: JsonObject, pinLimit: number | undefined, prefix: string): void => {
  requireField(fields.fullMeters === undefined || (isFiniteNumber(fields.fullMeters) && fields.fullMeters >= 0), `${prefix}.fullMeters`)
  if (fields.fullSequences === undefined && fields.lineOrder === undefined) return
  const active = fields.sequences as LayerSequence[]
  requireField(
    validateSequences(fields.fullSequences, pinLimit) &&
      (fields.fullSequences as LayerSequence[]).length === active.length &&
      active.every((sequence, layer) => isPrefixOf(sequence, (fields.fullSequences as LayerSequence[])[layer])),
    `${prefix}.fullSequences`,
  )
  requireField(isLineOrderOf(fields.lineOrder, fields.fullSequences as LayerSequence[]), `${prefix}.lineOrder`)
}

const validateResult = (result: unknown, enforcePinLimit: boolean, prefix: string): ProjectResult => {
  requireField(isObject(result), prefix)
  const fields = result as JsonObject
  const inputFrame = fields.inputFrame === undefined ? undefined : validateFrame(fields.inputFrame, `${prefix}.inputFrame`)
  if (fields.inputThreads !== undefined) validateThreads(fields.inputThreads, `${prefix}.inputThreads`)
  const pinLimit = enforcePinLimit ? inputFrame?.pinCount : undefined
  requireField(validateSequences(fields.sequences, pinLimit), `${prefix}.sequences`)
  requireField(isNumberArray(fields.linesPerLayer), `${prefix}.linesPerLayer`)
  requireField(isNumberArray(fields.metersPerLayer), `${prefix}.metersPerLayer`)
  requireField(isFiniteNumber(fields.meanCoverage), `${prefix}.meanCoverage`)
  requireField(isNonEmptyString(fields.sequencesHash), `${prefix}.sequencesHash`)
  requireField(fields.secondaryInputFingerprint === undefined || isNonEmptyString(fields.secondaryInputFingerprint), `${prefix}.secondaryInputFingerprint`)
  validateFullSolve(fields, pinLimit, prefix)
  return fields as unknown as ProjectResult
}

const validateProgress = (progress: unknown): Record<string, SpinProgress> => {
  if (progress === undefined) return {}
  requireField(
    isObject(progress) &&
      Object.values(progress).every(
        (entry) =>
          isObject(entry) &&
          isFiniteNumber(entry.position) &&
          isNumberArray(entry.bookmarks) &&
          isFiniteNumber(entry.blockSize) &&
          isFiniteNumber(entry.tempoMs),
      ),
    'progressBySequencesHash',
  )
  return progress as Record<string, SpinProgress>
}

const validateArchivedResults = (archived: unknown): Record<string, ArchivedResult> => {
  if (archived === undefined) return {}
  requireField(isObject(archived), 'archivedResults')
  const entries = Object.entries(archived as JsonObject).map(([hash, entry]) => {
    const prefix = 'archivedResults'
    requireField(isObject(entry) && typeof entry.archivedAt === 'string', prefix)
    const fields = entry as JsonObject
    const frame = validateFrame(fields.frame, `${prefix}.frame`)
    const result = validateResult(fields.result, true, `${prefix}.result`)
    const threads = validateThreads(fields.threads, `${prefix}.threads`)
    const validated: ArchivedResult = { result, threads, frame, archivedAt: fields.archivedAt as string }
    if (fields.threadsMayDiffer === true) validated.threadsMayDiffer = true
    return [hash, validated] as const
  })
  return Object.fromEntries(entries)
}

const validateLayerBudgets = (budgets: unknown, field = 'layerBudgetMeters'): (number | undefined)[] => {
  if (budgets === undefined) return []
  requireField(Array.isArray(budgets) && budgets.every((budget) => budget === null || budget === undefined || isFiniteNumber(budget)), field)
  return (budgets as (number | null | undefined)[]).map((budget) => budget ?? undefined)
}

const validateEngine = (engine: unknown): SolverEngine => {
  if (engine === undefined) return 'layered'
  requireField(engine === 'layered' || engine === 'classic', 'engine')
  return engine as SolverEngine
}

const validateLayeredPalette = (palette: unknown): LayeredPalette | undefined => {
  if (palette === undefined) return undefined
  const field = 'layeredPalette'
  requireField(isObject(palette) && isHexColor(palette.background), field)
  const fields = palette as JsonObject
  return {
    threads: validateThreads(fields.threads, field),
    background: fields.background as string,
    layerBudgetMeters: validateLayerBudgets(fields.layerBudgetMeters, field),
  }
}

const adjustmentNumberKeys = ['brightness', 'contrast', 'saturation', 'whitePoint', 'blackPoint'] as const

const validateAdjustments = (adjustments: unknown): ImageAdjustments => {
  if (adjustments === undefined) return { ...neutralAdjustments }
  requireField(
    isObject(adjustments) &&
      typeof adjustments.enabled === 'boolean' &&
      adjustmentNumberKeys.every((key) => isFiniteNumber(adjustments[key])) &&
      areAdjustmentsValid(adjustments as unknown as ImageAdjustments),
    'adjustments',
  )
  const fields = adjustments as JsonObject
  return {
    enabled: fields.enabled as boolean,
    ...Object.fromEntries(adjustmentNumberKeys.map((key) => [key, fields[key] as number])),
  } as ImageAdjustments
}

const isWithin = (value: unknown, limits: { min: number; max: number }): boolean => isFiniteNumber(value) && value >= limits.min && value <= limits.max

const validatePortraitPrep = (prep: unknown): PortraitPrepSettings => {
  if (prep === undefined) return { ...defaultPortraitPrep }
  requireField(
    isObject(prep) &&
      typeof prep.enabled === 'boolean' &&
      typeof prep.markSubjectImportant === 'boolean' &&
      portraitPresetIds.includes(prep.preset as PortraitPrepSettings['preset']) &&
      smoothingLevels.includes(prep.smoothing as PortraitPrepSettings['smoothing']) &&
      isWithin(prep.backgroundGray, portraitPrepLimits.backgroundGray) &&
      isWithin(prep.outlineStrength, portraitPrepLimits.outlineStrength) &&
      isWithin(prep.localContrast, portraitPrepLimits.localContrast),
    'portraitPrep',
  )
  const fields = prep as JsonObject
  return {
    enabled: fields.enabled as boolean,
    preset: fields.preset as PortraitPrepSettings['preset'],
    backgroundGray: fields.backgroundGray as number,
    outlineStrength: fields.outlineStrength as number,
    localContrast: fields.localContrast as number,
    smoothing: fields.smoothing as PortraitPrepSettings['smoothing'],
    markSubjectImportant: fields.markSubjectImportant as boolean,
  }
}

const isPngDataUrl = (value: unknown): boolean => typeof value === 'string' && value.startsWith('data:image/png')

const validateOptionalSwitch = (value: unknown, field: string): boolean => {
  if (value === undefined) return false
  requireField(typeof value === 'boolean', field)
  return value as boolean
}

export const parseProject = (json: string): Project => {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new Error('The project file is not valid JSON.')
  }
  if (typeof parsed !== 'object' || parsed === null || !('schemaVersion' in parsed)) {
    throw new Error('The file contains no project version and is not a valid project.')
  }
  const { schemaVersion } = parsed as { schemaVersion: unknown }
  if (schemaVersion !== supportedSchemaVersion) {
    throw new Error(
      `Unknown project version ${String(schemaVersion)} – this app can only read version ${supportedSchemaVersion}.`,
    )
  }
  const fields = parsed as JsonObject
  for (const key of ['id', 'name', 'createdAt', 'sourceImageDataUrl', 'weightsPng']) {
    requireField(key === 'name' ? typeof fields[key] === 'string' : isNonEmptyString(fields[key]), key)
  }
  requireField(isHexColor(fields.background), 'background')
  requireField(isObject(fields.crop) && ['left', 'top', 'size'].every((key) => isFiniteNumber((fields.crop as JsonObject)[key])), 'crop')
  const frame = validateFrame(fields.frame, 'frame')
  const numbering = fields.numbering
  requireField(
    isObject(numbering) && Number.isInteger(numbering.pinZeroIndex) && isDirection(numbering.direction) && (numbering.firstLabel === 0 || numbering.firstLabel === 1),
    'numbering',
  )
  const threads = validateThreads(fields.threads, 'threads')
  requireField(isErrorMetric(fields.metric), 'metric')
  requireField(isFiniteNumber(fields.totalBudgetMeters) && fields.totalBudgetMeters >= 0, 'totalBudgetMeters')
  const layerBudgetMeters = validateLayerBudgets(fields.layerBudgetMeters)
  const progressBySequencesHash = validateProgress(fields.progressBySequencesHash)
  const archivedResults = validateArchivedResults(fields.archivedResults)
  const adjustments = validateAdjustments(fields.adjustments)
  const focusMode = validateOptionalSwitch(fields.focusMode, 'focusMode')
  const vividColors = validateOptionalSwitch(fields.vividColors, 'vividColors')
  requireField(
    fields.adjustmentsEnabledBeforeVivid === undefined || typeof fields.adjustmentsEnabledBeforeVivid === 'boolean',
    'adjustmentsEnabledBeforeVivid',
  )
  const portraitPrep = validatePortraitPrep(fields.portraitPrep)
  const engine = validateEngine(fields.engine)
  const layeredPalette = validateLayeredPalette(fields.layeredPalette)
  requireField(fields.subjectMaskPng === undefined || isPngDataUrl(fields.subjectMaskPng), 'subjectMaskPng')
  requireField(fields.paintedMaskPng === undefined || isPngDataUrl(fields.paintedMaskPng), 'paintedMaskPng')
  requireField(fields.subjectMarkKey === undefined || typeof fields.subjectMarkKey === 'string', 'subjectMarkKey')
  const result = fields.result === undefined || fields.result === null ? undefined : validateResult(fields.result, false, 'result')
  const { colorfulPalette: _colorfulPalette, ...supportedFields } = fields
  const project = { ...(supportedFields as unknown as Project), frame, threads, layerBudgetMeters, adjustments, focusMode, vividColors, portraitPrep, engine, progressBySequencesHash, archivedResults }
  if (layeredPalette === undefined) delete project.layeredPalette
  else project.layeredPalette = layeredPalette
  if (result === undefined) delete project.result
  else project.result = result
  return project
}

export const hasSpinProgress = (progress: SpinProgress | undefined): boolean =>
  progress !== undefined && (progress.position > 0 || progress.bookmarks.length > 0)

const archiveCurrentResult = (project: Project, nextHash: string): Record<string, ArchivedResult> => {
  const previous = project.result
  if (previous === undefined || previous.sequencesHash === nextHash) return project.archivedResults
  if (!hasSpinProgress(project.progressBySequencesHash[previous.sequencesHash])) return project.archivedResults
  const hasSnapshot = previous.inputThreads !== undefined && previous.inputFrame !== undefined
  const archived: ArchivedResult = {
    result: previous,
    threads: previous.inputThreads ?? project.threads,
    frame: previous.inputFrame ?? project.frame,
    archivedAt: new Date().toISOString(),
  }
  if (!hasSnapshot && !isResultCurrent(project)) archived.threadsMayDiffer = true
  return { ...project.archivedResults, [previous.sequencesHash]: archived }
}

export const withNewResult = (project: Project, result: SolveResult, solvedFrom: Project = project): Project => {
  const sequencesHash = hashSequences(result.sequences)
  const fullSolve: FullSolve = { sequences: result.sequences, lineOrder: result.lineOrder }
  return {
    ...project,
    result: {
      sequences: result.sequences,
      linesPerLayer: result.linesPerLayer,
      metersPerLayer: result.metersPerLayer,
      meanCoverage: result.meanCoverage,
      sequencesHash,
      fullSequences: result.sequences,
      lineOrder: result.lineOrder,
      fullMeters: truncateResult(fullSolve, Infinity, solvedFrom.frame).totalMeters,
      inputFingerprint: resultInputFingerprint(solvedFrom),
      secondaryInputFingerprint: secondaryInputFingerprint(solvedFrom),
      inputThreads: solvedFrom.threads,
      inputFrame: solvedFrom.frame,
    },
    progressBySequencesHash: { ...project.progressBySequencesHash },
    archivedResults: archiveCurrentResult(project, sequencesHash),
  }
}

export const fullSolveOf = (result: ProjectResult): FullSolve | undefined =>
  result.fullSequences !== undefined && result.lineOrder !== undefined
    ? { sequences: result.fullSequences, lineOrder: result.lineOrder }
    : undefined

export const resultFrame = (project: Project): FrameConfig => project.result?.inputFrame ?? project.frame

export const withThreadLength = (project: Project, meters: number, weights: Float32Array): Project => {
  const previous = project.result
  const fullSolve = previous === undefined ? undefined : fullSolveOf(previous)
  if (previous === undefined || fullSolve === undefined) return project
  const frame = resultFrame(project)
  const truncated = truncateResult(fullSolve, meters, frame)
  const sequencesHash = hashSequences(truncated.sequences)
  return {
    ...project,
    result: {
      ...previous,
      sequences: truncated.sequences,
      linesPerLayer: truncated.linesPerLayer,
      metersPerLayer: truncated.metersPerLayer,
      meanCoverage: meanCoverageOf(truncated.sequences, frame, weights),
      sequencesHash,
    },
    progressBySequencesHash: { ...project.progressBySequencesHash },
    archivedResults: archiveCurrentResult(project, sequencesHash),
  }
}

export const activeLines = (result: ProjectResult): ResumeLines | undefined => {
  const fullSolve = fullSolveOf(result)
  if (fullSolve === undefined) return undefined
  const activeLineCount = result.linesPerLayer.reduce((total, lines) => total + lines, 0)
  return { sequences: result.sequences, lineOrder: fullSolve.lineOrder.slice(0, activeLineCount) }
}

export const extendedTarget = (project: Project, extraMeters: number): number =>
  Math.round((project.result?.metersPerLayer ?? []).reduce((total, meters) => total + meters, 0)) + extraMeters
