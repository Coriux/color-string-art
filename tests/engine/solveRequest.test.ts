import { describe, expect, it } from 'vitest'
import { solveClassic } from '../../src/engine/classic.ts'
import { solve } from '../../src/engine/solver.ts'
import { runSolveRequest } from '../../src/engine/solveRequest.ts'
import type { FrameConfig } from '../../src/engine/types.ts'

const resolution = 40
const frame: FrameConfig = { pinCount: 36, hoopDiameterMm: 630, nailDiameterMm: 2, threadDiameterMm: 0.22, minPinGap: 6, simResolution: resolution }
const target = new Float32Array(resolution * resolution * 3).map((_, index) => ((index / 3) % resolution < resolution / 2 ? 0.05 : 1))
const weights = new Float32Array(resolution * resolution).fill(1)

describe('runSolveRequest', () => {
  it('runs the classic solver for classic requests', () => {
    const input = { frame, target, targetResolution: resolution, weights, totalBudgetMeters: 8 }
    expect(runSolveRequest({ engine: 'classic', input })).toEqual(solveClassic(input))
  })

  it('runs the layered solver for layered requests', () => {
    const input = { frame, layerColors: [[0, 0, 0] as const], background: [1, 1, 1] as const, target, weights, metric: 'oklab' as const, totalBudgetMeters: 8 }
    expect(runSolveRequest({ engine: 'layered', input })).toEqual(solve(input))
  })

  it('passes progress and cancellation through', () => {
    const input = { frame, target, targetResolution: resolution, weights, totalBudgetMeters: 1e6 }
    const lines: number[] = []
    const result = runSolveRequest({ engine: 'classic', input }, (progress) => lines.push(progress.lines), () => lines.length > 0)
    expect(result.stoppedBecause).toBe('cancelled')
    expect(lines[0]).toBe(50)
  })
})
