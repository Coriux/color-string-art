import type { ErrorMetric, FrameConfig, LayerSequence, Thread } from '../engine/types.ts'
import type { SolveResult } from '../engine/solver.ts'
import type { PinNumbering } from './pinNumbering.ts'
import { areAdjustmentsValid, isNeutralAdjustments, neutralAdjustments } from './imageAdjustments.ts'
import type { ImageAdjustments } from './imageAdjustments.ts'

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

export const hashSequences = (sequences: LayerSequence[]): string => fnv1a(JSON.stringify(sequences))

export const resultInputFingerprint = (project: Project): string =>
  fnv1a(
    JSON.stringify({
      threads: project.threads.map(({ id, hex }) => ({ id, hex })),
      background: project.background,
      frame: project.frame,
    }),
  )

export const projectAdjustments = (project: Project): ImageAdjustments => project.adjustments ?? neutralAdjustments

export const projectFocusMode = (project: Project): boolean => project.focusMode === true

export const secondaryInputFingerprint = (project: Project): string => {
  const adjustments = projectAdjustments(project)
  return fnv1a(
    JSON.stringify({
      crop: project.crop,
      weightsPng: project.weightsPng,
      metric: project.metric,
      totalBudgetMeters: project.totalBudgetMeters,
      layerBudgetMeters: project.threads.map((_, layer) => project.layerBudgetMeters[layer] ?? null),
      ...(isNeutralAdjustments(adjustments) ? {} : { adjustments }),
      ...(projectFocusMode(project) ? { focusMode: true } : {}),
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

const validateLayerBudgets = (budgets: unknown): (number | undefined)[] => {
  if (budgets === undefined) return []
  requireField(Array.isArray(budgets) && budgets.every((budget) => budget === null || budget === undefined || isFiniteNumber(budget)), 'layerBudgetMeters')
  return (budgets as (number | null | undefined)[]).map((budget) => budget ?? undefined)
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

const validateFocusMode = (focusMode: unknown): boolean => {
  if (focusMode === undefined) return false
  requireField(typeof focusMode === 'boolean', 'focusMode')
  return focusMode as boolean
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
  const focusMode = validateFocusMode(fields.focusMode)
  const result = fields.result === undefined || fields.result === null ? undefined : validateResult(fields.result, false, 'result')
  const project = { ...(fields as unknown as Project), frame, threads, layerBudgetMeters, adjustments, focusMode, progressBySequencesHash, archivedResults }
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

export const withNewResult = (project: Project, result: SolveResult): Project => {
  const sequencesHash = hashSequences(result.sequences)
  return {
    ...project,
    result: {
      sequences: result.sequences,
      linesPerLayer: result.linesPerLayer,
      metersPerLayer: result.metersPerLayer,
      meanCoverage: result.meanCoverage,
      sequencesHash,
      inputFingerprint: resultInputFingerprint(project),
      secondaryInputFingerprint: secondaryInputFingerprint(project),
      inputThreads: project.threads,
      inputFrame: project.frame,
    },
    progressBySequencesHash: { ...project.progressBySequencesHash },
    archivedResults: archiveCurrentResult(project, sequencesHash),
  }
}
