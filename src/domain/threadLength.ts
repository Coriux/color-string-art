import { segmentLengthMm } from '../engine/geometry.ts'
import type { FrameConfig, LayerSequence } from '../engine/types.ts'

export interface FullSolve {
  sequences: LayerSequence[]
  lineOrder: number[]
}

export interface TruncatedResult {
  sequences: LayerSequence[]
  linesPerLayer: number[]
  metersPerLayer: number[]
  lineCount: number
  totalMeters: number
}

export function truncateResult(full: FullSolve, meters: number, frame: FrameConfig): TruncatedResult {
  const layerCount = full.sequences.length
  const linesPerLayer = new Array<number>(layerCount).fill(0)
  const metersPerLayer = new Array<number>(layerCount).fill(0)
  let totalMeters = 0
  let lineCount = 0
  for (const layer of full.lineOrder) {
    const { start, steps } = full.sequences[layer]
    const index = linesPerLayer[layer]
    const from = index === 0 ? start : steps[index - 1]
    const lengthMeters = segmentLengthMm(from, steps[index], frame) / 1000
    if (totalMeters + lengthMeters > meters) break
    linesPerLayer[layer]++
    metersPerLayer[layer] += lengthMeters
    totalMeters += lengthMeters
    lineCount++
  }
  const sequences =
    lineCount === full.lineOrder.length
      ? full.sequences
      : full.sequences.map(({ start, steps }, layer) => ({ start, steps: steps.slice(0, linesPerLayer[layer]) }))
  return { sequences, linesPerLayer, metersPerLayer, lineCount, totalMeters }
}
