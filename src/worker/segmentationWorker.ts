import { maskFromLogits, modelInputTensor } from '../domain/subjectMask.ts'
import { subjectModel } from '../ui/subjectDetection.ts'
import type { DetectionBackend, DetectionWorkerRequest, DetectionWorkerResponse } from '../ui/subjectDetection.ts'
import { loadModelBytes } from './subjectModelLoader.ts'
import { runWithBackendFallback, supportsHalfFloatWebGpu } from './subjectInference.ts'
import type { GpuAdapterSource } from './subjectInference.ts'
import asyncifyWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import plainWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

type OrtModule = typeof import('onnxruntime-web')

interface GpuNavigator {
  gpu?: GpuAdapterSource
}

const progressStepShare = 0.005

function respond(message: DetectionWorkerResponse): void {
  self.postMessage(message)
}

async function loadRuntime(backend: DetectionBackend): Promise<OrtModule> {
  const ort = (backend === 'webgpu' ? await import('onnxruntime-web/webgpu') : await import('onnxruntime-web/wasm')) as unknown as OrtModule
  ort.env.wasm.wasmPaths = { wasm: backend === 'webgpu' ? asyncifyWasmUrl : plainWasmUrl }
  ort.env.logLevel = 'error'
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  return ort
}

async function downloadModel(): Promise<ArrayBuffer> {
  let lastReported = -1
  return loadModelBytes(
    {
      url: subjectModel.url,
      expectedBytes: subjectModel.bytes,
      expectedSha256: subjectModel.sha256,
      cacheName: subjectModel.cacheName,
      fetchModel: (url) => fetch(url),
      cacheStorage: typeof caches === 'undefined' ? undefined : caches,
    },
    (loaded, total) => {
      if (loaded < total && loaded - lastReported < total * progressStepShare) return
      lastReported = loaded
      respond({ type: 'progress', progress: { phase: 'download', loaded, total } })
    },
  )
}

async function inferLogits(backend: DetectionBackend, modelBytes: ArrayBuffer, input: Float32Array): Promise<Float32Array> {
  const ort = await loadRuntime(backend)
  const executionProviders = backend === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm']
  const session = await ort.InferenceSession.create(new Uint8Array(modelBytes), { executionProviders, graphOptimizationLevel: 'all', logSeverityLevel: 3 })
  try {
    respond({ type: 'progress', progress: { phase: 'detecting' } })
    const side = subjectModel.inputSide
    const outputs = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, side, side]) })
    const output = outputs[session.outputNames[0]]
    return output.data instanceof Float32Array ? output.data.slice() : Float32Array.from(output.data as ArrayLike<number>)
  } finally {
    await session.release().catch(() => {})
  }
}

async function detect(request: DetectionWorkerRequest): Promise<void> {
  const modelBytes = await downloadModel()
  const reportLoading = () => respond({ type: 'progress', progress: { phase: 'loading' } })
  reportLoading()
  const side = subjectModel.inputSide
  const input = modelInputTensor(request.image.rgba, request.image.width, request.image.height, side)
  const prefersWebGpu = await supportsHalfFloatWebGpu((self.navigator as Navigator & GpuNavigator).gpu)
  const { result: logits, backend } = await runWithBackendFallback(prefersWebGpu, (candidate) => inferLogits(candidate, modelBytes, input), reportLoading)
  respond({ type: 'done', mask: maskFromLogits(logits, side, request.maskWidth, request.maskHeight), backend })
}

self.onmessage = (event: MessageEvent<DetectionWorkerRequest>) => {
  detect(event.data).catch((error: unknown) => {
    respond({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  })
}
