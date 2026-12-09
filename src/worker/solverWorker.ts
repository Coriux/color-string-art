import { solve } from '../engine/solver.ts'
import type { SolveInput, SolveProgress, SolveResult } from '../engine/solver.ts'

export type WorkerRequest = { type: 'start'; input: SolveInput } | { type: 'cancel' }

export type WorkerResponse =
  | { type: 'progress'; progress: SolveProgress }
  | { type: 'done'; result: SolveResult }
  | { type: 'error'; message: string }

let cancelRequested = false

function respond(message: WorkerResponse): void {
  self.postMessage(message)
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data
  if (request.type === 'cancel') {
    cancelRequested = true
    return
  }
  cancelRequested = false
  try {
    const result = solve(
      request.input,
      (progress) => respond({ type: 'progress', progress }),
      () => cancelRequested,
    )
    respond({ type: 'done', result })
  } catch (error) {
    respond({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
