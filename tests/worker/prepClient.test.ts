import { describe, expect, it } from 'vitest'
import { createPrepClient } from '../../src/worker/prepClient.ts'
import type { PrepWorkerRequest, PrepWorkerResponse } from '../../src/worker/prepClient.ts'
import { defaultPortraitPrep } from '../../src/domain/portraitPrep.ts'
import type { CachedPrepRequest } from '../../src/domain/preparedTarget.ts'

class FakeWorker {
  posted: PrepWorkerRequest[] = []
  terminated = false
  onmessage: ((event: MessageEvent<PrepWorkerResponse>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  postMessage(message: PrepWorkerRequest) {
    this.posted.push(message)
  }
  terminate() {
    this.terminated = true
  }
  answer(index: number, target: number[]) {
    const id = this.posted[index].id
    this.onmessage?.({ data: { id, target: Float32Array.from(target) } } as MessageEvent<PrepWorkerResponse>)
  }
}

const request = (gray: number): CachedPrepRequest => ({
  sourceKey: 'source',
  image: { width: 1, height: 1, rgba: new Uint8ClampedArray(4) },
  mask: { width: 1, height: 1, values: new Uint8ClampedArray(1) },
  crop: { left: 0, top: 0, size: 1 },
  resolution: 1,
  settings: { ...defaultPortraitPrep, enabled: true, backgroundGray: gray },
})

const setup = () => {
  const worker = new FakeWorker()
  const client = createPrepClient(() => worker as unknown as Worker)
  return { worker, client }
}

describe('createPrepClient', () => {
  it('resolves with the prepared target from the worker', async () => {
    const { worker, client } = setup()
    const pending = client.run(request(100))
    worker.answer(0, [0.5])
    expect(Array.from((await pending)!.target)).toEqual([0.5])
  })

  it('runs only the newest of several quick requests and drops the stale ones', async () => {
    const { worker, client } = setup()
    const first = client.run(request(1))
    const second = client.run(request(2))
    const third = client.run(request(3))
    expect(worker.posted).toHaveLength(1)
    expect(await second).toBeNull()
    worker.answer(0, [1])
    expect(await first).toBeNull()
    expect(worker.posted).toHaveLength(2)
    expect(worker.posted[1].request.settings.backgroundGray).toBe(3)
    worker.answer(1, [3])
    expect(Array.from((await third)!.target)).toEqual([3])
  })

  it('rejects when the worker reports an error', async () => {
    const { worker, client } = setup()
    const pending = client.run(request(1))
    worker.onmessage?.({ data: { id: worker.posted[0].id, error: 'out of memory' } } as MessageEvent<PrepWorkerResponse>)
    await expect(pending).rejects.toThrow('out of memory')
  })

  it('can run again after the worker could not be started', async () => {
    const worker = new FakeWorker()
    let attempts = 0
    const client = createPrepClient(() => {
      attempts++
      if (attempts === 1) throw new Error('worker blocked')
      return worker as unknown as Worker
    })
    await expect(client.run(request(1))).rejects.toThrow('worker blocked')
    const retried = client.run(request(1))
    worker.answer(0, [0.5])
    expect(Array.from((await retried)!.target)).toEqual([0.5])
  })

  it('terminates the worker on dispose', () => {
    const { worker, client } = setup()
    client.run(request(1))
    client.dispose()
    expect(worker.terminated).toBe(true)
  })
})
