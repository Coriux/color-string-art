import { describe, expect, it, vi } from 'vitest'
import { runWithBackendFallback, supportsHalfFloatWebGpu } from '../../src/worker/subjectInference.ts'

const gpuWith = (features: string[] | null) => ({ requestAdapter: async () => (features === null ? null : { features: new Set(features) }) })

describe('supportsHalfFloatWebGpu', () => {
  it('needs an adapter with 16-bit floats', async () => {
    expect(await supportsHalfFloatWebGpu(gpuWith(['shader-f16']))).toBe(true)
    expect(await supportsHalfFloatWebGpu(gpuWith(['timestamp-query']))).toBe(false)
    expect(await supportsHalfFloatWebGpu(gpuWith(null))).toBe(false)
    expect(await supportsHalfFloatWebGpu(undefined)).toBe(false)
  })

  it('treats a failing adapter request as no WebGPU', async () => {
    const gpu = {
      requestAdapter: async () => {
        throw new Error('blocked')
      },
    }
    expect(await supportsHalfFloatWebGpu(gpu)).toBe(false)
  })
})

describe('runWithBackendFallback', () => {
  it('uses WebGPU alone when it works', async () => {
    const run = vi.fn(async (backend: string) => `mask from ${backend}`)
    expect(await runWithBackendFallback(true, run, () => {})).toEqual({ result: 'mask from webgpu', backend: 'webgpu' })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('repeats a failed WebGPU run once on WASM', async () => {
    const onRetry = vi.fn()
    const run = vi.fn(async (backend: string) => {
      if (backend === 'webgpu') throw new Error('device lost')
      return 'mask'
    })
    expect(await runWithBackendFallback(true, run, onRetry)).toEqual({ result: 'mask', backend: 'wasm' })
    expect(run.mock.calls.map(([backend]) => backend)).toEqual(['webgpu', 'wasm'])
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('reports the WASM error when both fail and never retries a WASM run', async () => {
    const run = vi.fn(async (backend: string) => {
      throw new Error(`${backend} broken`)
    })
    await expect(runWithBackendFallback(true, run, () => {})).rejects.toThrow('wasm broken')
    run.mockClear()
    await expect(runWithBackendFallback(false, run, () => {})).rejects.toThrow('wasm broken')
    expect(run).toHaveBeenCalledTimes(1)
  })
})
