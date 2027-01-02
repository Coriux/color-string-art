import type { SolveProgress, SolveResult } from '../engine/solver.ts'
import type { SolveRequest } from '../engine/solveRequest.ts'
import type { WorkerRequest, WorkerResponse } from './solverWorker.ts'

export class SolveCancelledError extends Error {
  constructor() {
    super('Computation cancelled')
    this.name = 'SolveCancelledError'
  }
}

export function startSolve(
  solveRequest: SolveRequest,
  onProgress: (progress: SolveProgress) => void,
): { result: Promise<SolveResult>; cancel(): void } {
  const worker = new Worker(new URL('./solverWorker.ts', import.meta.url), { type: 'module' })
  let rejectResult: (reason: Error) => void = () => {}
  const result = new Promise<SolveResult>((resolve, reject) => {
    rejectResult = reject
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data
      if (message.type === 'progress') {
        onProgress(message.progress)
        return
      }
      worker.terminate()
      if (message.type === 'done') resolve(message.result)
      else reject(new Error(message.message))
    }
    worker.onerror = (event) => {
      worker.terminate()
      reject(new Error(event.message))
    }
  })
  const request: WorkerRequest = { type: 'start', request: solveRequest }
  worker.postMessage(request)
  return {
    result,
    cancel() {
      worker.terminate()
      rejectResult(new SolveCancelledError())
    },
  }
}
