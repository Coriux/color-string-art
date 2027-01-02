import { maskFromLogits, modelInputTensor } from '../domain/subjectMask.ts'
import { subjectModel } from '../ui/subjectDetection.ts'
import type { DetectionBackend, DetectionWorkerRequest, DetectionWorkerResponse } from '../ui/subjectDetection.ts'
import { loadModelBytes } from './subjectModelLoader.ts'
import asyncifyWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import plainWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

type OrtModule = typeof import('onnxruntime-web')

interface GpuNavigator {
  gpu?: { requestAdapter(): Promise<unknown> }
}

const progressStepShare = 0.005

function respond(message: DetectionWorkerResponse): void {
  self.postMessage(message)
}

async function hasWebGpuAdapter(): Promise<boolean> {
  try {
    const gpu = (self.navigator as Navigator & GpuNavigator).gpu
    return gpu !== undefined && (await gpu.requestAdapter()) !== null
  } catch {
    return false
  }
}

async function loadRuntime(): Promise<{ ort: OrtModule; backend: DetectionBackend }> {
  if (await hasWebGpuAdapter()) {
    const ort = (await import('onnxruntime-web/webgpu')) as unknown as OrtModule
    ort.env.wasm.wasmPaths = { wasm: asyncifyWasmUrl }
    return { ort, backend: 'webgpu' }
  }
  const ort = (await import('onnxruntime-web/wasm')) as unknown as OrtModule
  ort.env.wasm.wasmPaths = { wasm: plainWasmUrl }
  return { ort, backend: 'wasm' }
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

async function detect(request: DetectionWorkerRequest): Promise<void> {
  const modelBytes = await downloadModel()
  respond({ type: 'progress', progress: { phase: 'loading' } })
  const { ort, backend } = await loadRuntime()
  ort.env.logLevel = 'error'
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  const executionProviders = backend === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm']
  const session = await ort.InferenceSession.create(new Uint8Array(modelBytes), { executionProviders, graphOptimizationLevel: 'all', logSeverityLevel: 3 })
  respond({ type: 'progress', progress: { phase: 'detecting' } })
  const side = subjectModel.inputSide
  const input = modelInputTensor(request.image.rgba, request.image.width, request.image.height, side)
  const outputs = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, side, side]) })
  const output = outputs[session.outputNames[0]]
  const logits = output.data instanceof Float32Array ? output.data : Float32Array.from(output.data as ArrayLike<number>)
  const mask = maskFromLogits(logits, side, request.maskWidth, request.maskHeight)
  await session.release()
  respond({ type: 'done', mask, backend })
}

self.onmessage = (event: MessageEvent<DetectionWorkerRequest>) => {
  detect(event.data).catch((error: unknown) => {
    respond({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  })
}
