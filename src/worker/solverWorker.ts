import { runSolveRequest } from '../engine/solveRequest.ts'
import type { SolveRequest } from '../engine/solveRequest.ts'
import type { SolveProgress, SolveResult } from '../engine/solver.ts'

export type WorkerRequest = { type: 'start'; request: SolveRequest } | { type: 'cancel' }

export type WorkerResponse =
  | { type: 'progress'; progress: SolveProgress }
  | { type: 'done'; result: SolveResult }
  | { type: 'error'; message: string }

let cancelRequested = false

function respond(message: WorkerResponse): void {
  self.postMessage(message)
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const message = event.data
  if (message.type === 'cancel') {
    cancelRequested = true
    return
  }
  cancelRequested = false
  try {
    const result = runSolveRequest(
      message.request,
      (progress) => respond({ type: 'progress', progress }),
      () => cancelRequested,
    )
    respond({ type: 'done', result })
  } catch (error) {
    respond({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
