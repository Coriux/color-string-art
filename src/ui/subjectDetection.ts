import { maskStorageSize } from '../domain/subjectMask.ts'
import type { GrayImage } from '../domain/subjectMask.ts'

export const subjectModel = {
  url: 'https://huggingface.co/studioludens/birefnet-lite-512/resolve/962e67969ec6acec9c19fab76acee4f5e22e990c/onnx/model_fp16.onnx',
  bytes: 98484532,
  sha256: 'eff9216bb2f9d3f023d9c2b7196845a7485739ab1f231593633e4d2344ffc516',
  cacheName: 'csa-models-v1',
  inputSide: 512,
}

export const subjectModelSizeLabel = `${Math.round(subjectModel.bytes / 1_000_000)} MB`

export const downloadQuestion = `Download subject detection (${subjectModelSizeLabel}, once)?\n\nIt is stored in this browser for next time. Your photo never leaves this device.`

export type DetectionProgress = { phase: 'download'; loaded: number; total: number } | { phase: 'loading' } | { phase: 'detecting' }

export type DetectionBackend = 'webgpu' | 'wasm'

export interface DetectionImage {
  width: number
  height: number
  rgba: Uint8ClampedArray
}

export interface DetectionWorkerRequest {
  type: 'detect'
  image: DetectionImage
  maskWidth: number
  maskHeight: number
}

export type DetectionWorkerResponse =
  | { type: 'progress'; progress: DetectionProgress }
  | { type: 'done'; mask: GrayImage; backend: DetectionBackend }
  | { type: 'error'; message: string }

export type DetectionErrorKind = 'memory' | 'network' | 'unsupported' | 'failed' | 'cancelled'

export class SubjectDetectionError extends Error {
  readonly kind: DetectionErrorKind

  constructor(kind: DetectionErrorKind, message: string) {
    super(message)
    this.name = 'SubjectDetectionError'
    this.kind = kind
  }
}

export interface SupportEnvironment {
  userAgent: string
  deviceMemory?: number
  mobile?: boolean
  maxTouchPoints?: number
  hasWorker: boolean
  hasCaches: boolean
  hasWebAssembly: boolean
}

export type SupportVerdict = { supported: true } | { supported: false; reason: 'mobile' | 'memory' | 'browser' }

const minimumDeviceMemoryGb = 4
const mobileUserAgent = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/i

interface NavigatorHints {
  deviceMemory?: number
  userAgentData?: { mobile?: boolean }
}

export const currentSupportEnvironment = (): SupportEnvironment => {
  const hints = navigator as Navigator & NavigatorHints
  return {
    userAgent: navigator.userAgent,
    deviceMemory: hints.deviceMemory,
    mobile: hints.userAgentData?.mobile,
    maxTouchPoints: navigator.maxTouchPoints,
    hasWorker: typeof Worker !== 'undefined',
    hasCaches: typeof caches !== 'undefined',
    hasWebAssembly: typeof WebAssembly !== 'undefined',
  }
}

const isTouchMac = ({ userAgent, maxTouchPoints }: SupportEnvironment): boolean => /Macintosh/i.test(userAgent) && (maxTouchPoints ?? 0) > 1

export function segmentationSupport(environment: SupportEnvironment = currentSupportEnvironment()): SupportVerdict {
  if (!environment.hasWorker || !environment.hasCaches || !environment.hasWebAssembly) return { supported: false, reason: 'browser' }
  if (environment.mobile === true || mobileUserAgent.test(environment.userAgent) || isTouchMac(environment)) return { supported: false, reason: 'mobile' }
  if (environment.deviceMemory !== undefined && environment.deviceMemory < minimumDeviceMemoryGb) return { supported: false, reason: 'memory' }
  return { supported: true }
}

const defaultCacheStorage = (): CacheStorage | undefined => (typeof caches === 'undefined' ? undefined : caches)

export async function isSubjectModelCached(cacheStorage: CacheStorage | undefined = defaultCacheStorage()): Promise<boolean> {
  if (!cacheStorage) return false
  const cache = await cacheStorage.open(subjectModel.cacheName)
  return (await cache.match(subjectModel.url)) !== undefined
}

export async function removeSubjectModel(cacheStorage: CacheStorage | undefined = defaultCacheStorage()): Promise<void> {
  if (!cacheStorage) return
  await cacheStorage.delete(subjectModel.cacheName)
}

export async function requestPersistentStorage(): Promise<void> {
  try {
    await navigator.storage?.persist?.()
  } catch {
    return
  }
}

export function classifyDetectionError(message: string): Exclude<DetectionErrorKind, 'cancelled'> {
  if (/bad_alloc|out of memory|allocation failed|memory/i.test(message)) return 'memory'
  if (/fetch|network|download|incomplete/i.test(message)) return 'network'
  if (/no available backend|webassembly|not supported/i.test(message)) return 'unsupported'
  return 'failed'
}

const createDefaultWorker = (): Worker => new Worker(new URL('../worker/segmentationWorker.ts', import.meta.url), { type: 'module' })

export function detectSubject(
  image: DetectionImage,
  onProgress: (progress: DetectionProgress) => void,
  createWorker: () => Worker = createDefaultWorker,
): { result: Promise<GrayImage>; cancel(): void } {
  let rejectResult: (error: SubjectDetectionError) => void = () => {}
  let worker: Worker | null = null
  const stop = () => {
    worker?.terminate()
    worker = null
  }
  const result = new Promise<GrayImage>((resolve, reject) => {
    rejectResult = reject
    try {
      worker = createWorker()
    } catch (error) {
      reject(new SubjectDetectionError('unsupported', error instanceof Error ? error.message : String(error)))
      return
    }
    worker.onmessage = (event: MessageEvent<DetectionWorkerResponse>) => {
      const message = event.data
      if (message.type === 'progress') {
        onProgress(message.progress)
        return
      }
      stop()
      if (message.type === 'done') resolve(message.mask)
      else reject(new SubjectDetectionError(classifyDetectionError(message.message), message.message))
    }
    worker.onerror = (event: ErrorEvent) => {
      event.preventDefault?.()
      stop()
      const message = event.message || 'The subject detection stopped unexpectedly.'
      reject(new SubjectDetectionError(classifyDetectionError(message), message))
    }
    const size = maskStorageSize(image.width, image.height)
    const request: DetectionWorkerRequest = { type: 'detect', image, maskWidth: size.width, maskHeight: size.height }
    worker.postMessage(request)
  })
  return {
    result,
    cancel() {
      stop()
      rejectResult(new SubjectDetectionError('cancelled', 'Subject detection cancelled'))
    },
  }
}

export type DetectionState =
  | { status: 'idle' }
  | { status: 'running'; progress: DetectionProgress | null }
  | { status: 'error'; kind: Exclude<DetectionErrorKind, 'cancelled'>; message: string }
