import { describe, expect, it } from 'vitest'
import { solveClassic } from '../../src/engine/classic.ts'
import { solve } from '../../src/engine/solver.ts'
import { truncateResult } from '../../src/domain/threadLength.ts'
import type { SolveInput, SolveResult } from '../../src/engine/solver.ts'
import type { FrameConfig, Rgb } from '../../src/engine/types.ts'

const resolution = 120
const frame: FrameConfig = { pinCount: 72, hoopDiameterMm: 630, nailDiameterMm: 2, threadDiameterMm: 0.22, minPinGap: 8, simResolution: resolution }
const weights = new Float32Array(resolution * resolution).fill(1)

const syntheticTarget = () => {
  const target = new Float32Array(resolution * resolution * 3)
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const offset = (y * resolution + x) * 3
      const inDisc = Math.hypot(x - 50, y - 60) < 30
      const inBand = Math.abs(y - 0.5 * x - 40) < 6
      target[offset] = inDisc ? 0.02 : inBand ? 0.6 : 0.85
      target[offset + 1] = inDisc ? 0.02 : inBand ? 0.05 : 0.85
      target[offset + 2] = inDisc ? 0.03 : inBand ? 0.05 : 0.8
    }
  }
  return target
}

const target = syntheticTarget()
const layeredInput = (totalBudgetMeters: number): SolveInput => ({
  frame,
  layerColors: [[0.6, 0.04, 0.04] as Rgb, [0.01, 0.01, 0.01] as Rgb],
  background: [1, 1, 1],
  target,
  weights,
  metric: 'oklab',
  totalBudgetMeters,
})

const classicInput = (totalBudgetMeters: number) => ({ frame, target, targetResolution: resolution, weights, totalBudgetMeters })

const resumeOf = (result: SolveResult) => ({ sequences: result.sequences, lineOrder: result.lineOrder })

const comparable = (result: SolveResult) => ({
  sequences: result.sequences,
  lineOrder: result.lineOrder,
  linesPerLayer: result.linesPerLayer,
  stoppedBecause: result.stoppedBecause,
})

describe('extending a layered result', () => {
  it('continues a 1 km run by 0.5 km exactly like a fresh 1.5 km run', () => {
    const first = solve(layeredInput(1000))
    expect(first.stoppedBecause).toBe('budget')
    const extended = solve({ ...layeredInput(1500), resumeFrom: resumeOf(first) })
    const fresh = solve(layeredInput(1500))
    expect(comparable(extended)).toEqual(comparable(fresh))
    extended.metersPerLayer.forEach((meters, layer) => expect(meters).toBeCloseTo(fresh.metersPerLayer[layer], 9))
    expect(extended.meanCoverage).toBeCloseTo(fresh.meanCoverage, 9)
  }, 60_000)

  it('keeps the existing lines as the start of the extended sequence', () => {
    const first = solve(layeredInput(200))
    const extended = solve({ ...layeredInput(300), resumeFrom: resumeOf(first) })
    first.sequences.forEach((sequence, layer) => {
      expect(extended.sequences[layer].start).toEqual(sequence.start)
      expect(extended.sequences[layer].steps.slice(0, sequence.steps.length)).toEqual(sequence.steps)
    })
    expect(extended.lineOrder.slice(0, first.lineOrder.length)).toEqual(first.lineOrder)
  })
})

describe('resuming from given lines', () => {
  const handMade = {
    sequences: [
      { start: { pin: 5, direction: 'cw' as const }, steps: [{ pin: 30, direction: 'ccw' as const }] },
      { start: { pin: 40, direction: 'cw' as const }, steps: [{ pin: 60, direction: 'cw' as const }, { pin: 10, direction: 'ccw' as const }] },
    ],
    lineOrder: [1, 0, 1],
  }

  it('layered solver keeps hand-made lines and continues from their last pins', () => {
    const result = solve({ ...layeredInput(60), resumeFrom: handMade })
    expect(result.sequences[0].start).toEqual(handMade.sequences[0].start)
    expect(result.sequences[0].steps[0]).toEqual(handMade.sequences[0].steps[0])
    expect(result.sequences[1].steps.slice(0, 2)).toEqual(handMade.sequences[1].steps)
    expect(result.lineOrder.slice(0, 3)).toEqual([1, 0, 1])
    expect(result.lineOrder.length).toBeGreaterThan(3)
  })

  it('classic solver keeps hand-made lines and only re-wraps the last nail towards the new line', () => {
    const classicLines = { sequences: [{ start: { pin: 18, direction: 'cw' as const }, steps: [{ pin: 50, direction: 'ccw' as const }, { pin: 3, direction: 'cw' as const }] }], lineOrder: [0, 0] }
    const result = solveClassic({ ...classicInput(60), resumeFrom: classicLines })
    expect(result.sequences[0].start).toEqual(classicLines.sequences[0].start)
    expect(result.sequences[0].steps.length).toBeGreaterThan(2)
    expect(result.sequences[0].steps[0]).toEqual({ pin: 50, direction: 'ccw' })
    const nextPin = result.sequences[0].steps[2].pin
    expect(result.sequences[0].steps[1]).toEqual({ pin: 3, direction: nextPin > 50 ? 'ccw' : 'cw' })
    expect(result.sequences[0].steps[2].pin).not.toBe(3)
  })
})

describe('extending a classic result', () => {
  it('continues a 1 km run by 0.5 km exactly like a fresh 1.5 km run', () => {
    const first = solveClassic(classicInput(1000))
    expect(first.stoppedBecause).toBe('budget')
    const extended = solveClassic({ ...classicInput(1500), resumeFrom: resumeOf(first) })
    const fresh = solveClassic(classicInput(1500))
    expect(comparable(extended)).toEqual(comparable(fresh))
    expect(extended.metersPerLayer[0]).toBeCloseTo(fresh.metersPerLayer[0], 9)
  }, 60_000)

  it('continues a shortened result exactly like a fresh run', () => {
    const fresh = solveClassic(classicInput(300))
    for (const meters of [100, 101, 102, 103]) {
      const { sequences, lineOrder } = resumeOf(fresh)
      const shortened = truncateResult({ sequences, lineOrder }, meters, frame)
      const extended = solveClassic({ ...classicInput(300), resumeFrom: { sequences: shortened.sequences, lineOrder: lineOrder.slice(0, shortened.lineCount) } })
      expect(comparable(extended)).toEqual(comparable(fresh))
      expect(extended.metersPerLayer).toEqual(fresh.metersPerLayer)
    }
  })

  it.each([100, 101, 102, 103])('sets the wrap direction of the former last nail when extending (%i m)', (meters) => {
    const first = solveClassic(classicInput(meters))
    const extended = solveClassic({ ...classicInput(150), resumeFrom: resumeOf(first) })
    expect(comparable(extended)).toEqual(comparable(solveClassic(classicInput(150))))
  })
})
