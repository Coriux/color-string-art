import { describe, expect, it } from 'vitest'
import { hexToLinearRgb } from '../../src/engine/color.ts'
import { defaultChromaWeight, vividChromaWeight } from '../../src/engine/layerStack.ts'
import { runSolveRequest } from '../../src/engine/solveRequest.ts'
import { solve } from '../../src/engine/solver.ts'
import type { SolveInput, SolveResult } from '../../src/engine/solver.ts'
import type { FrameConfig } from '../../src/engine/types.ts'

const resolution = 80
const frame: FrameConfig = { pinCount: 48, hoopDiameterMm: 630, nailDiameterMm: 2, threadDiameterMm: 0.6, minPinGap: 6, simResolution: resolution }

const mutedRedAndGrayTarget = () => {
  const mutedRed = hexToLinearRgb('#8A5550')
  const gray = hexToLinearRgb('#808080')
  const target = new Float32Array(resolution * resolution * 3)
  for (let pixel = 0; pixel < resolution * resolution; pixel++) {
    target.set(pixel % resolution < resolution / 2 ? mutedRed : gray, pixel * 3)
  }
  return target
}

const inputFor = (totalBudgetMeters: number, chromaWeight?: number): SolveInput => ({
  frame,
  layerColors: [hexToLinearRgb('#C8102E'), hexToLinearRgb('#151515')],
  background: [1, 1, 1],
  target: mutedRedAndGrayTarget(),
  weights: new Float32Array(resolution * resolution).fill(1),
  metric: 'oklab',
  totalBudgetMeters,
  ...(chromaWeight === undefined ? {} : { chromaWeight }),
})

const linesOf = ({ sequences, lineOrder, stoppedBecause }: SolveResult) => ({ sequences, lineOrder, stoppedBecause })

describe('color weight of the OKLab error', () => {
  it('counts color differences five times by default and fifteen times for vivid colors', () => {
    expect(defaultChromaWeight).toBe(5)
    expect(vividChromaWeight).toBe(15)
  })

  it('a run without a color weight equals a run with the default weight', () => {
    expect(solve(inputFor(60))).toEqual(solve(inputFor(60, defaultChromaWeight)))
  })

  it('the vivid weight changes the lines', () => {
    expect(linesOf(solve(inputFor(60, vividChromaWeight)))).not.toEqual(linesOf(solve(inputFor(60))))
  })

  it('leaves the linear RGB metric untouched', () => {
    const linear = (chromaWeight?: number) => solve({ ...inputFor(60, chromaWeight), metric: 'linearRgb' })
    expect(linear(vividChromaWeight)).toEqual(linear())
  })

  it('reaches the solver through the solve request and continues a resumed run with the same weight', () => {
    const run = (input: SolveInput) => runSolveRequest({ engine: 'layered', input })
    const first = run(inputFor(60, vividChromaWeight))
    expect(first.stoppedBecause).toBe('budget')
    const resumeFrom = { sequences: first.sequences, lineOrder: first.lineOrder }
    const extended = run({ ...inputFor(90, vividChromaWeight), resumeFrom })
    const fresh = run(inputFor(90, vividChromaWeight))
    expect(linesOf(extended)).toEqual(linesOf(fresh))
    expect(linesOf(extended)).not.toEqual(linesOf(run({ ...inputFor(90), resumeFrom })))
  })
})
