import type { ErrorMetric, FrameConfig, LayerSequence, Thread } from '../engine/types.ts'
import type { SolveResult } from '../engine/solver.ts'
import type { PinNumbering } from './pinNumbering.ts'

export interface SpinProgress {
  position: number
  bookmarks: number[]
  blockSize: number
  tempoMs: number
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
  result?: {
    sequences: LayerSequence[]
    linesPerLayer: number[]
    metersPerLayer: number[]
    meanCoverage: number
    sequencesHash: string
    inputFingerprint?: string
  }
  progressBySequencesHash: Record<string, SpinProgress>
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

export const isResultCurrent = (project: Project): boolean =>
  project.result !== undefined && project.result.inputFingerprint === resultInputFingerprint(project)

export const serializeProject = (project: Project): string => JSON.stringify(project)

export const parseProject = (json: string): Project => {
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch {
    throw new Error('Die Projektdatei ist keine gültige JSON-Datei.')
  }
  if (typeof parsed !== 'object' || parsed === null || !('schemaVersion' in parsed)) {
    throw new Error('Die Datei enthält keine Projektversion und ist kein gültiges Projekt.')
  }
  const { schemaVersion } = parsed as { schemaVersion: unknown }
  if (schemaVersion !== supportedSchemaVersion) {
    throw new Error(
      `Unbekannte Projektversion ${String(schemaVersion)} – diese App kann nur Version ${supportedSchemaVersion} lesen.`,
    )
  }
  const project = parsed as Project
  return {
    ...project,
    layerBudgetMeters: project.layerBudgetMeters.map((budget) => budget ?? undefined),
  }
}

export const withNewResult = (project: Project, result: SolveResult): Project => ({
  ...project,
  result: {
    sequences: result.sequences,
    linesPerLayer: result.linesPerLayer,
    metersPerLayer: result.metersPerLayer,
    meanCoverage: result.meanCoverage,
    sequencesHash: hashSequences(result.sequences),
    inputFingerprint: resultInputFingerprint(project),
  },
  progressBySequencesHash: { ...project.progressBySequencesHash },
})
