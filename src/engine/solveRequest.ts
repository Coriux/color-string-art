import { solveClassic } from './classic.ts'
import type { ClassicSolveInput } from './classic.ts'
import { solve } from './solver.ts'
import type { SolveInput, SolveProgress, SolveResult } from './solver.ts'

export type SolveRequest = { engine: 'layered'; input: SolveInput } | { engine: 'classic'; input: ClassicSolveInput }

export function runSolveRequest(
  request: SolveRequest,
  onProgress?: (progress: SolveProgress) => void,
  shouldCancel?: () => boolean,
): SolveResult {
  return request.engine === 'classic'
    ? solveClassic(request.input, onProgress, shouldCancel)
    : solve(request.input, onProgress, shouldCancel)
}
