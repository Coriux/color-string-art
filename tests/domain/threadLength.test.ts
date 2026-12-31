import { describe, expect, it } from 'vitest'
import { solve } from '../../src/engine/solver.ts'
import type { SolveInput } from '../../src/engine/solver.ts'
import type { FrameConfig, Rgb } from '../../src/engine/types.ts'
import { meanCoverageOf } from '../../src/engine/layerStack.ts'
import { truncateResult } from '../../src/domain/threadLength.ts'

const resolution = 120
const frame: FrameConfig = {
  pinCount: 72,
  hoopDiameterMm: 630,
  nailDiameterMm: 2,
  threadDiameterMm: 0.22,
  minPinGap: 8,
  simResolution: resolution,
}
const white: Rgb = [1, 1, 1]
const layerColors: Rgb[] = [[1, 0, 0], [0, 0, 1], [0.05, 0.05, 0.05]]

function circleWeights(): Float32Array {
  const weights = new Float32Array(resolution * resolution)
  const center = (resolution - 1) / 2
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      if (Math.hypot(x - center, y - center) <= resolution / 2) weights[y * resolution + x] = 1
    }
  }
  return weights
}

function threeColorTarget(): Float32Array {
  const target = new Float32Array(resolution * resolution * 3)
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const color = y < resolution / 3 ? layerColors[2] : x < resolution / 2 ? layerColors[0] : layerColors[1]
      target.set(color, (y * resolution + x) * 3)
    }
  }
  return target
}

const weights = circleWeights()
const target = threeColorTarget()

const solveWith = (totalBudgetMeters: number, layerBudgetMeters?: (number | undefined)[]) => {
  const input: SolveInput = { frame, layerColors, background: white, target, weights, metric: 'linearRgb', totalBudgetMeters, layerBudgetMeters }
  return solve(input)
}

const totalOf = (values: number[]) => values.reduce((sum, value) => sum + value, 0)

describe('truncateResult', () => {
  const fullBudget = 90
  const full = solveWith(fullBudget)

  it('returns the original sequences when truncating at the full length', () => {
    const fullMeters = truncateResult(full, Infinity, frame).totalMeters
    expect(fullMeters).toBeCloseTo(totalOf(full.metersPerLayer), 9)
    const truncated = truncateResult(full, fullMeters, frame)
    expect(truncated.sequences).toBe(full.sequences)
    expect(truncated.linesPerLayer).toEqual(full.linesPerLayer)
    expect(truncated.metersPerLayer).toEqual(full.metersPerLayer)
    expect(truncated.lineCount).toBe(full.lineOrder.length)
    expect(truncateResult(full, fullBudget * 2, frame).sequences).toBe(full.sequences)
  })

  it('returns empty prefixes for zero meters', () => {
    const truncated = truncateResult(full, 0, frame)
    expect(truncated.lineCount).toBe(0)
    expect(truncated.linesPerLayer).toEqual([0, 0, 0])
    expect(truncated.metersPerLayer).toEqual([0, 0, 0])
    truncated.sequences.forEach((sequence, layer) => {
      expect(sequence.start).toEqual(full.sequences[layer].start)
      expect(sequence.steps).toEqual([])
    })
  })

  it.each([3.7, 12, 25.5, 44, 61.25, 80])('equals a fresh solve with a total budget of %f m', (meters) => {
    const truncated = truncateResult(full, meters, frame)
    const fresh = solveWith(meters)
    expect(truncated.sequences).toEqual(fresh.sequences)
    expect(truncated.linesPerLayer).toEqual(fresh.linesPerLayer)
    expect(truncated.metersPerLayer).toEqual(fresh.metersPerLayer)
    expect(truncated.lineCount).toBe(totalOf(fresh.linesPerLayer))
    expect(totalOf(truncated.metersPerLayer)).toBeLessThanOrEqual(meters)
    expect(meanCoverageOf(truncated.sequences, frame, weights)).toBeCloseTo(fresh.meanCoverage, 9)
  })

  it('equals a fresh solve when one color has its own cap', () => {
    const layerBudgets = [undefined, 9, undefined]
    const fullWithCap = solveWith(fullBudget, layerBudgets)
    const truncated = truncateResult(fullWithCap, 50, frame)
    const fresh = solveWith(50, layerBudgets)
    expect(truncated.sequences).toEqual(fresh.sequences)
    expect(truncated.metersPerLayer).toEqual(fresh.metersPerLayer)
  })

  it('keeps every truncated sequence a prefix of the full sequence', () => {
    const truncated = truncateResult(full, 33, frame)
    truncated.sequences.forEach((sequence, layer) => {
      expect(sequence.steps).toEqual(full.sequences[layer].steps.slice(0, truncated.linesPerLayer[layer]))
    })
    expect(full.sequences[0].steps.length).toBe(full.linesPerLayer[0])
  })
})

describe('meanCoverageOf', () => {
  it('matches the coverage the solver reports', () => {
    const full = solveWith(70)
    expect(meanCoverageOf(full.sequences, frame, weights)).toBeCloseTo(full.meanCoverage, 9)
  })

  it('is zero without lines or without weighted pixels', () => {
    const empty = [{ start: { pin: 0, direction: 'cw' as const }, steps: [] }]
    expect(meanCoverageOf(empty, frame, weights)).toBe(0)
    const full = solveWith(20)
    expect(meanCoverageOf(full.sequences, frame, new Float32Array(resolution * resolution))).toBe(0)
  })
})
