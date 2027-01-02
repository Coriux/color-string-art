import type { CachedPrepRequest, PreparedTarget } from '../domain/preparedTarget.ts'

export interface PrepWorkerRequest {
  id: number
  request: CachedPrepRequest
}

export type PrepWorkerResponse = ({ id: number } & PreparedTarget) | { id: number; error: string }

export interface PrepClient {
  run(request: CachedPrepRequest): Promise<PreparedTarget | null>
  dispose(): void
}

interface QueuedRun {
  id: number
  request: CachedPrepRequest
  resolve: (result: PreparedTarget | null) => void
  reject: (error: Error) => void
}

const createDefaultWorker = (): Worker => new Worker(new URL('./prepWorker.ts', import.meta.url), { type: 'module' })

export function createPrepClient(createWorker: () => Worker = createDefaultWorker): PrepClient {
  let worker: Worker | null = null
  let running: QueuedRun | null = null
  let waiting: QueuedRun | null = null
  let nextId = 1

  const post = (run: QueuedRun) => {
    running = run
    const message: PrepWorkerRequest = { id: run.id, request: run.request }
    try {
      ensureWorker().postMessage(message)
    } catch (error) {
      finishRunning((failed) => failed.reject(error instanceof Error ? error : new Error(String(error))))
    }
  }

  const finishRunning = (settle: (run: QueuedRun) => void) => {
    const finished = running
    running = null
    if (finished) {
      if (waiting) finished.resolve(null)
      else settle(finished)
    }
    if (waiting) {
      const next = waiting
      waiting = null
      post(next)
    }
  }

  const ensureWorker = (): Worker => {
    if (worker) return worker
    worker = createWorker()
    worker.onmessage = (event: MessageEvent<PrepWorkerResponse>) => {
      const response = event.data
      if (response.id !== running?.id) return
      if ('error' in response) finishRunning((run) => run.reject(new Error(response.error)))
      else finishRunning((run) => run.resolve({ target: response.target }))
    }
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault?.()
      worker?.terminate()
      worker = null
      finishRunning((run) => run.reject(new Error(event.message || 'Portrait prep failed')))
    }
    return worker
  }

  return {
    run(request) {
      return new Promise<PreparedTarget | null>((resolve, reject) => {
        const run: QueuedRun = { id: nextId++, request, resolve, reject }
        if (running === null) {
          post(run)
          return
        }
        waiting?.resolve(null)
        waiting = run
      })
    },
    dispose() {
      worker?.terminate()
      worker = null
      running?.resolve(null)
      waiting?.resolve(null)
      running = null
      waiting = null
    },
  }
}
