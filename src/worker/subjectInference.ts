import type { DetectionBackend } from '../ui/subjectDetection.ts'

export interface GpuAdapterSource {
  requestAdapter(): Promise<{ features: { has(feature: string): boolean } } | null>
}

const halfFloatFeature = 'shader-f16'

export async function supportsHalfFloatWebGpu(gpu: GpuAdapterSource | undefined): Promise<boolean> {
  try {
    const adapter = await gpu?.requestAdapter()
    return adapter?.features.has(halfFloatFeature) === true
  } catch {
    return false
  }
}

export async function runWithBackendFallback<Result>(
  prefersWebGpu: boolean,
  run: (backend: DetectionBackend) => Promise<Result>,
  onRetry: () => void,
): Promise<{ result: Result; backend: DetectionBackend }> {
  if (prefersWebGpu) {
    try {
      return { result: await run('webgpu'), backend: 'webgpu' }
    } catch {
      onRetry()
    }
  }
  return { result: await run('wasm'), backend: 'wasm' }
}
