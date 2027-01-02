import { describe, expect, it } from 'vitest'
import { loadModelBytes } from '../../src/worker/subjectModelLoader.ts'

const url = 'https://example.test/model.onnx'

class FakeCache {
  stored = new Map<string, ArrayBuffer>()
  async match(key: string) {
    const bytes = this.stored.get(key)
    return bytes ? new Response(bytes) : undefined
  }
  async delete(key: string) {
    return this.stored.delete(key)
  }
  async put(key: string, response: Response) {
    this.stored.set(key, await response.arrayBuffer())
  }
}

const sha256Of = async (values: number[]): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(values))), (byte) => byte.toString(16).padStart(2, '0')).join('')

const fakeCacheStorage = (cache: FakeCache) => ({ open: async () => cache }) as unknown as CacheStorage

const streamedFetch = (chunks: number[][], contentLength?: number) => {
  const calls: string[] = []
  const fetchModel = async (requested: string) => {
    calls.push(requested)
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(Uint8Array.from(chunk))
        controller.close()
      },
    })
    return new Response(stream, { headers: contentLength === undefined ? {} : { 'content-length': String(contentLength) } })
  }
  return { fetchModel, calls }
}

describe('loadModelBytes', () => {
  it('downloads with progress and stores the model in the cache', async () => {
    const cache = new FakeCache()
    const { fetchModel } = streamedFetch([[1, 2], [3, 4, 5]], 5)
    const progress: [number, number][] = []
    const bytes = await loadModelBytes({ url, expectedBytes: 5, expectedSha256: await sha256Of([1, 2, 3, 4, 5]), cacheName: 'models', fetchModel, cacheStorage: fakeCacheStorage(cache) }, (loaded, total) =>
      progress.push([loaded, total]),
    )
    expect(Array.from(new Uint8Array(bytes))).toEqual([1, 2, 3, 4, 5])
    expect(progress).toEqual([
      [2, 5],
      [5, 5],
    ])
    expect(cache.stored.get(url)?.byteLength).toBe(5)
  })

  it('uses the cached model without downloading', async () => {
    const cache = new FakeCache()
    cache.stored.set(url, Uint8Array.from([9, 9, 9]).buffer)
    const { fetchModel, calls } = streamedFetch([])
    const bytes = await loadModelBytes({ url, expectedBytes: 3, expectedSha256: await sha256Of([9, 9, 9]), cacheName: 'models', fetchModel, cacheStorage: fakeCacheStorage(cache) }, () => {})
    expect(new Uint8Array(bytes)[0]).toBe(9)
    expect(calls).toEqual([])
  })

  it('falls back to the known size when the server sends no length', async () => {
    const { fetchModel } = streamedFetch([[1, 2, 3]])
    const progress: [number, number][] = []
    await loadModelBytes({ url, expectedBytes: 3, expectedSha256: await sha256Of([1, 2, 3]), cacheName: 'models', fetchModel, cacheStorage: fakeCacheStorage(new FakeCache()) }, (loaded, total) => progress.push([loaded, total]))
    expect(progress).toEqual([[3, 3]])
  })

  it('refuses and does not cache an incomplete download', async () => {
    const cache = new FakeCache()
    const { fetchModel } = streamedFetch([[1, 2]], 5)
    await expect(loadModelBytes({ url, expectedBytes: 5, expectedSha256: await sha256Of([]), cacheName: 'models', fetchModel, cacheStorage: fakeCacheStorage(cache) }, () => {})).rejects.toThrow(/incomplete/i)
    expect(cache.stored.size).toBe(0)
  })

  it('reports a failed request as a download error', async () => {
    const fetchModel = async () => new Response('gone', { status: 404 })
    await expect(loadModelBytes({ url, expectedBytes: 5, expectedSha256: await sha256Of([]), cacheName: 'models', fetchModel, cacheStorage: fakeCacheStorage(new FakeCache()) }, () => {})).rejects.toThrow(/download failed/i)
  })

  it('still returns the model when the browser refuses to store it', async () => {
    const cache = new FakeCache()
    cache.put = async () => {
      throw new DOMException('quota', 'QuotaExceededError')
    }
    const { fetchModel } = streamedFetch([[1, 2, 3]], 3)
    const bytes = await loadModelBytes({ url, expectedBytes: 3, expectedSha256: await sha256Of([1, 2, 3]), cacheName: 'models', fetchModel, cacheStorage: fakeCacheStorage(cache) }, () => {})
    expect(bytes.byteLength).toBe(3)
  })

  it('refuses and does not cache a download whose checksum differs', async () => {
    const cache = new FakeCache()
    const { fetchModel } = streamedFetch([[1, 2, 4]], 3)
    await expect(
      loadModelBytes({ url, expectedBytes: 3, expectedSha256: await sha256Of([1, 2, 3]), cacheName: 'models', fetchModel, cacheStorage: fakeCacheStorage(cache) }, () => {}),
    ).rejects.toThrow(/download.*checksum/i)
    expect(cache.stored.size).toBe(0)
  })

  it('replaces a damaged cached model with a fresh download', async () => {
    const cache = new FakeCache()
    cache.stored.set(url, Uint8Array.from([7, 7, 7]).buffer)
    const { fetchModel, calls } = streamedFetch([[1, 2, 3]], 3)
    const bytes = await loadModelBytes({ url, expectedBytes: 3, expectedSha256: await sha256Of([1, 2, 3]), cacheName: 'models', fetchModel, cacheStorage: fakeCacheStorage(cache) }, () => {})
    expect(calls).toEqual([url])
    expect(Array.from(new Uint8Array(bytes))).toEqual([1, 2, 3])
    expect(Array.from(new Uint8Array(cache.stored.get(url)!))).toEqual([1, 2, 3])
  })
})
