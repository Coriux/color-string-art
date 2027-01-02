import { createTargetPreparer } from '../domain/preparedTarget.ts'
import type { PrepWorkerRequest, PrepWorkerResponse } from './prepClient.ts'

const preparer = createTargetPreparer()

self.onmessage = (event: MessageEvent<PrepWorkerRequest>) => {
  const { id, request } = event.data
  try {
    const prepared = preparer.prepare(request)
    const response: PrepWorkerResponse = { id, ...prepared }
    self.postMessage(response, { transfer: [prepared.target.buffer, prepared.coverage.buffer] })
  } catch (error) {
    const response: PrepWorkerResponse = { id, error: error instanceof Error ? error.message : String(error) }
    self.postMessage(response)
  }
}
