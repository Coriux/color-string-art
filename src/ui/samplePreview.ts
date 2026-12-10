import type { SampleImage } from './samples.ts'

export interface SamplePreviewThread {
  id: string
  name: string
  hex: string
}

export interface SamplePreviewStats {
  palette: SamplePreviewThread[]
  linesPerLayer: number[]
  metersPerLayer: number[]
  meanCoverage: number
  stoppedBecause: 'noGain' | 'budget' | 'cancelled'
  runtimeSeconds: number
  settings: { colors: number; budgetMeters: number; metric: string; pins: number }
}

const stopReasons = ['noGain', 'budget', 'cancelled']

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const isNumberArray = (value: unknown): value is number[] => Array.isArray(value) && value.every(isFiniteNumber)

function parseThread(value: unknown): SamplePreviewThread {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.hex !== 'string' ||
    !/^#[0-9a-fA-F]{6}$/.test(value.hex)
  ) {
    throw new Error('Invalid palette entry')
  }
  return { id: value.id, name: value.name, hex: value.hex }
}

export function parseSamplePreviewStats(input: unknown): SamplePreviewStats {
  if (!isRecord(input)) throw new Error('Preview stats must be an object')
  const { palette, linesPerLayer, metersPerLayer, meanCoverage, stoppedBecause, runtimeSeconds, settings } = input
  if (!Array.isArray(palette) || palette.length === 0) throw new Error('Preview palette is missing')
  if (!isNumberArray(linesPerLayer) || !isNumberArray(metersPerLayer)) throw new Error('Preview layer data is invalid')
  if (linesPerLayer.length !== palette.length || metersPerLayer.length !== palette.length) {
    throw new Error('Preview layer data does not match the palette')
  }
  if (!isFiniteNumber(meanCoverage) || meanCoverage < 0 || meanCoverage > 1) throw new Error('Preview coverage is invalid')
  if (typeof stoppedBecause !== 'string' || !stopReasons.includes(stoppedBecause)) {
    throw new Error('Preview stop reason is invalid')
  }
  if (!isFiniteNumber(runtimeSeconds)) throw new Error('Preview runtime is invalid')
  if (
    !isRecord(settings) ||
    !isFiniteNumber(settings.colors) ||
    !isFiniteNumber(settings.budgetMeters) ||
    typeof settings.metric !== 'string' ||
    !isFiniteNumber(settings.pins)
  ) {
    throw new Error('Preview settings are invalid')
  }
  return {
    palette: palette.map(parseThread),
    linesPerLayer,
    metersPerLayer,
    meanCoverage,
    stoppedBecause: stoppedBecause as SamplePreviewStats['stoppedBecause'],
    runtimeSeconds,
    settings: {
      colors: settings.colors,
      budgetMeters: settings.budgetMeters,
      metric: settings.metric,
      pins: settings.pins,
    },
  }
}

export const samplePreviewImageUrl = (sample: SampleImage): string =>
  `${import.meta.env.BASE_URL}samples/previews/${sample.id}.png`

export const samplePreviewStatsUrl = (sample: SampleImage): string =>
  `${import.meta.env.BASE_URL}samples/previews/${sample.id}.json`

export async function loadSamplePreviewStats(sample: SampleImage): Promise<SamplePreviewStats> {
  const response = await fetch(samplePreviewStatsUrl(sample))
  if (!response.ok) throw new Error(`Preview request failed (${response.status})`)
  return parseSamplePreviewStats(await response.json())
}
