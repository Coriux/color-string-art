import { describe, expect, it, vi } from 'vitest'
import {
  SubjectDetectionError,
  classifyDetectionError,
  currentSupportEnvironment,
  detectSubject,
  isSubjectModelCached,
  removeSubjectModel,
  segmentationSupport,
  subjectModel,
} from '../../src/ui/subjectDetection.ts'
import type { DetectionProgress, DetectionWorkerRequest, DetectionWorkerResponse } from '../../src/ui/subjectDetection.ts'

const desktop = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140', deviceMemory: 8, hasWorker: true, hasCaches: true, hasWebAssembly: true }

class FakeCacheStorage {
  entries = new Map<string, Map<string, string>>()
  async open(name: string) {
    const entries = this.entries.get(name) ?? new Map<string, string>()
    this.entries.set(name, entries)
    return {
      match: async (url: string) => (entries.has(url) ? new Response(entries.get(url)) : undefined),
      delete: async (url: string) => entries.delete(url),
    }
  }
  async delete(name: string) {
    return this.entries.delete(name)
  }
}

class FakeWorker {
  posted: DetectionWorkerRequest[] = []
  terminated = false
  onmessage: ((event: MessageEvent<DetectionWorkerResponse>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  postMessage(message: DetectionWorkerRequest) {
    this.posted.push(message)
  }
  terminate() {
    this.terminated = true
  }
  send(data: DetectionWorkerResponse) {
    this.onmessage?.({ data } as MessageEvent<DetectionWorkerResponse>)
  }
}

const image = { width: 4, height: 2, rgba: new Uint8ClampedArray(32) }

describe('subjectModel', () => {
  it('pins the BiRefNet-lite 512 revision', () => {
    expect(subjectModel.url).toBe(
      'https://huggingface.co/studioludens/birefnet-lite-512/resolve/962e67969ec6acec9c19fab76acee4f5e22e990c/onnx/model_fp16.onnx',
    )
    expect(subjectModel.bytes).toBe(98484532)
    expect(subjectModel.sha256).toBe('eff9216bb2f9d3f023d9c2b7196845a7485739ab1f231593633e4d2344ffc516')
  })
})

describe('segmentationSupport', () => {
  it('supports a desktop browser', () => {
    expect(segmentationSupport(desktop)).toEqual({ supported: true })
  })

  it('declines phones and tablets', () => {
    expect(segmentationSupport({ ...desktop, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148' })).toEqual({ supported: false, reason: 'mobile' })
    expect(segmentationSupport({ ...desktop, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Safari' })).toEqual({ supported: false, reason: 'mobile' })
    expect(segmentationSupport({ ...desktop, mobile: true })).toEqual({ supported: false, reason: 'mobile' })
  })

  it('declines an iPad that identifies as a Mac but keeps Macs without a touchscreen', () => {
    const safari = { ...desktop, deviceMemory: undefined, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15' }
    expect(segmentationSupport({ ...safari, maxTouchPoints: 5 })).toEqual({ supported: false, reason: 'mobile' })
    expect(segmentationSupport({ ...safari, maxTouchPoints: 0 })).toEqual({ supported: true })
  })

  it('keeps Windows computers with a touchscreen', () => {
    expect(segmentationSupport({ ...desktop, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140', maxTouchPoints: 10 })).toEqual({ supported: true })
  })

  it('reads the touch points of the current device', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', maxTouchPoints: 5 })
    expect(currentSupportEnvironment().maxTouchPoints).toBe(5)
    vi.unstubAllGlobals()
  })

  it('declines devices with little memory', () => {
    expect(segmentationSupport({ ...desktop, deviceMemory: 2 })).toEqual({ supported: false, reason: 'memory' })
  })

  it('declines browsers without workers, cache storage or WebAssembly', () => {
    expect(segmentationSupport({ ...desktop, hasCaches: false })).toEqual({ supported: false, reason: 'browser' })
    expect(segmentationSupport({ ...desktop, hasWebAssembly: false })).toEqual({ supported: false, reason: 'browser' })
  })
})

describe('model cache', () => {
  it('reports and removes the downloaded model', async () => {
    const cacheStorage = new FakeCacheStorage()
    expect(await isSubjectModelCached(cacheStorage as unknown as CacheStorage)).toBe(false)
    cacheStorage.entries.set(subjectModel.cacheName, new Map([[subjectModel.url, 'bytes']]))
    expect(await isSubjectModelCached(cacheStorage as unknown as CacheStorage)).toBe(true)
    await removeSubjectModel(cacheStorage as unknown as CacheStorage)
    expect(await isSubjectModelCached(cacheStorage as unknown as CacheStorage)).toBe(false)
  })

  it('treats a missing cache storage as not downloaded', async () => {
    expect(await isSubjectModelCached(undefined)).toBe(false)
  })
})

describe('classifyDetectionError', () => {
  it('sorts failures into memory, network, unsupported and other', () => {
    expect(classifyDetectionError('std::bad_alloc')).toBe('memory')
    expect(classifyDetectionError('RangeError: Array buffer allocation failed')).toBe('memory')
    expect(classifyDetectionError('TypeError: Failed to fetch')).toBe('network')
    expect(classifyDetectionError('no available backend found. ERR: [wasm] RuntimeError')).toBe('unsupported')
    expect(classifyDetectionError('something odd')).toBe('failed')
  })
})

describe('detectSubject', () => {
  it('sends the image with the mask size and forwards progress', async () => {
    const worker = new FakeWorker()
    const progress: DetectionProgress[] = []
    const detection = detectSubject(image, (update) => progress.push(update), () => worker as unknown as Worker)
    expect(worker.posted[0]).toMatchObject({ type: 'detect', maskWidth: 4, maskHeight: 2 })
    worker.send({ type: 'progress', progress: { phase: 'download', loaded: 10, total: 100 } })
    worker.send({ type: 'progress', progress: { phase: 'detecting' } })
    worker.send({ type: 'done', mask: { width: 4, height: 2, values: new Uint8ClampedArray(8).fill(255) }, backend: 'wasm' })
    const mask = await detection.result
    expect(mask.values[0]).toBe(255)
    expect(progress).toEqual([{ phase: 'download', loaded: 10, total: 100 }, { phase: 'detecting' }])
    expect(worker.terminated).toBe(true)
  })

  it('rejects with a classified error', async () => {
    const worker = new FakeWorker()
    const detection = detectSubject(image, () => {}, () => worker as unknown as Worker)
    worker.send({ type: 'error', message: 'std::bad_alloc' })
    const error = await detection.result.catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(SubjectDetectionError)
    expect((error as SubjectDetectionError).kind).toBe('memory')
  })

  it('treats a crashed worker as a failure instead of throwing', async () => {
    const worker = new FakeWorker()
    const detection = detectSubject(image, () => {}, () => worker as unknown as Worker)
    worker.onerror?.({ message: '', preventDefault() {} } as ErrorEvent)
    await expect(detection.result).rejects.toBeInstanceOf(SubjectDetectionError)
  })

  it('stops the worker on cancel', async () => {
    const worker = new FakeWorker()
    const detection = detectSubject(image, () => {}, () => worker as unknown as Worker)
    detection.cancel()
    expect(worker.terminated).toBe(true)
    await expect(detection.result).rejects.toMatchObject({ kind: 'cancelled' })
  })
})
