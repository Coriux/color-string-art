import { describe, expect, it } from 'vitest'
import {
  alphaMaskOf,
  extractPrepInput,
  maskFromLogits,
  maskStorageSize,
  modelInputTensor,
  paintSubjectMask,
  resizeGray,
  sampleMask,
  subjectCoverage,
  subjectShare,
  withCorrections,
} from '../../src/domain/subjectMask.ts'
import type { GrayImage } from '../../src/domain/subjectMask.ts'

const solidRgba = (width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Uint8ClampedArray => {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set(pixel(x, y), (y * width + x) * 4)
  return rgba
}

const halfMask = (width: number, height: number): GrayImage => ({
  width,
  height,
  values: Uint8ClampedArray.from({ length: width * height }, (_, index) => (index % width < width / 2 ? 255 : 0)),
})

describe('alphaMaskOf', () => {
  it('returns null for an opaque image', () => {
    expect(alphaMaskOf(solidRgba(20, 10, () => [10, 20, 30, 255]), 20, 10)).toBeNull()
  })

  it('ignores a few anti-aliased edge pixels', () => {
    const rgba = solidRgba(100, 100, (x, y) => [0, 0, 0, x === 0 && y < 50 ? 128 : 255])
    expect(alphaMaskOf(rgba, 100, 100)).toBeNull()
  })

  it('returns null for a fully transparent image', () => {
    expect(alphaMaskOf(solidRgba(20, 20, () => [0, 0, 0, 0]), 20, 20)).toBeNull()
  })

  it('keeps the alpha channel as the subject mask', () => {
    const mask = alphaMaskOf(solidRgba(40, 20, (x) => [200, 10, 10, x < 10 ? 0 : 255]), 40, 20)
    expect(mask).not.toBeNull()
    expect(mask!.width).toBe(40)
    expect(mask!.height).toBe(20)
    expect(mask!.values[5]).toBe(0)
    expect(mask!.values[30]).toBe(255)
  })

  it('stores large masks at most 1024 pixels on the long side', () => {
    const mask = alphaMaskOf(solidRgba(2048, 1024, (x) => [0, 0, 0, x < 1024 ? 0 : 255]), 2048, 1024)
    expect([mask!.width, mask!.height]).toEqual([1024, 512])
    expect(mask!.values[100]).toBe(0)
    expect(mask!.values[900]).toBe(255)
  })
})

describe('maskStorageSize', () => {
  it('fits within 1024 pixels and keeps the aspect ratio', () => {
    expect(maskStorageSize(2048, 1536)).toEqual({ width: 1024, height: 768 })
    expect(maskStorageSize(800, 600)).toEqual({ width: 800, height: 600 })
  })
})

describe('modelInputTensor', () => {
  it('stretches to a square and normalizes with the ImageNet mean and deviation', () => {
    const tensor = modelInputTensor(solidRgba(8, 4, () => [255, 0, 128, 255]), 8, 4, 2)
    expect(tensor.length).toBe(3 * 2 * 2)
    expect(tensor[0]).toBeCloseTo((1 - 0.485) / 0.229, 4)
    expect(tensor[4]).toBeCloseTo((0 - 0.456) / 0.224, 4)
    expect(tensor[8]).toBeCloseTo((128 / 255 - 0.406) / 0.225, 4)
  })

  it('keeps the left half on the left of every plane', () => {
    const tensor = modelInputTensor(solidRgba(8, 8, (x) => (x < 4 ? [255, 255, 255, 255] : [0, 0, 0, 255])), 8, 8, 4)
    expect(tensor[0]).toBeGreaterThan(tensor[3])
  })
})

describe('maskFromLogits', () => {
  it('applies the sigmoid and resizes to the requested size', () => {
    const logits = Float32Array.from([10, -10, 10, -10])
    const mask = maskFromLogits(logits, 2, 4, 2)
    expect([mask.width, mask.height]).toEqual([4, 2])
    expect(mask.values[0]).toBe(255)
    expect(mask.values[3]).toBe(0)
  })
})

describe('resizeGray', () => {
  it('averages when shrinking and interpolates when growing', () => {
    const source: GrayImage = { width: 4, height: 1, values: Uint8ClampedArray.from([0, 255, 0, 255]) }
    expect(Array.from(resizeGray(source, 2, 1).values)).toEqual([128, 128])
    const grown = resizeGray({ width: 2, height: 1, values: Uint8ClampedArray.from([0, 255]) }, 4, 1)
    expect(grown.values[0]).toBe(0)
    expect(grown.values[3]).toBe(255)
    expect(grown.values[1]).toBeGreaterThan(0)
    expect(grown.values[1]).toBeLessThan(255)
  })
})

describe('sampleMask', () => {
  it('maps source coordinates onto a smaller mask', () => {
    const mask = halfMask(10, 10)
    expect(sampleMask(mask, 100, 100, 10, 50)).toBe(1)
    expect(sampleMask(mask, 100, 100, 90, 50)).toBe(0)
  })
})

describe('extractPrepInput', () => {
  it('cuts the crop at work size with sRGB colors and the aligned mask', () => {
    const rgba = solidRgba(200, 100, (x) => (x < 100 ? [255, 0, 0, 255] : [0, 0, 255, 255]))
    const mask = halfMask(100, 50)
    const input = extractPrepInput(rgba, 200, 100, mask, { left: 50, top: 0, size: 100 }, 50)
    expect(input.size).toBe(50)
    expect(input.rgb[0]).toBeCloseTo(1)
    expect(input.rgb[2]).toBeCloseTo(0)
    expect(input.alpha[0]).toBeCloseTo(1)
    expect(input.rgb[49 * 3 + 2]).toBeCloseTo(1)
    expect(input.alpha[49]).toBeCloseTo(0)
  })

  it('follows a moved crop without touching the mask', () => {
    const rgba = solidRgba(200, 100, () => [128, 128, 128, 255])
    const mask = halfMask(100, 50)
    const before = Array.from(mask.values)
    const right = extractPrepInput(rgba, 200, 100, mask, { left: 100, top: 0, size: 100 }, 20)
    expect(Array.from(right.alpha).every((value) => value === 0)).toBe(true)
    const left = extractPrepInput(rgba, 200, 100, mask, { left: 0, top: 0, size: 100 }, 20)
    expect(Array.from(left.alpha).every((value) => value === 1)).toBe(true)
    expect(Array.from(mask.values)).toEqual(before)
  })
})

describe('subjectCoverage', () => {
  it('samples the mask on the crop grid', () => {
    const coverage = subjectCoverage(halfMask(100, 50), 200, 100, { left: 50, top: 0, size: 100 }, 10)
    expect(coverage.length).toBe(100)
    expect(coverage[0]).toBeCloseTo(1)
    expect(coverage[9]).toBeCloseTo(0)
  })
})

describe('paintSubjectMask', () => {
  it('adds and removes subject at a crop position', () => {
    const mask: GrayImage = { width: 100, height: 50, values: new Uint8ClampedArray(100 * 50) }
    const crop = { left: 100, top: 0, size: 100 }
    paintSubjectMask(mask, 200, 100, crop, 10, 4.5, 4.5, 1, 255)
    expect(sampleMask(mask, 200, 100, 150, 50)).toBeCloseTo(1)
    expect(sampleMask(mask, 200, 100, 20, 50)).toBe(0)
    paintSubjectMask(mask, 200, 100, crop, 10, 4.5, 4.5, 1, 0)
    expect(sampleMask(mask, 200, 100, 150, 50)).toBe(0)
  })
})

describe('subjectShare', () => {
  it('returns the mean subject coverage', () => {
    expect(subjectShare(halfMask(10, 10))).toBeCloseTo(0.5)
  })
})

describe('withCorrections', () => {
  const mask = (values: number[], width = values.length): GrayImage => ({ width, height: values.length / width, values: Uint8ClampedArray.from(values) })

  it('puts the painted pixels of the current mask over a newly detected one', () => {
    const merged = withCorrections(mask([10, 20, 30, 40]), mask([255, 0, 255, 0]), mask([255, 255, 0, 0]))
    expect(Array.from(merged.values)).toEqual([255, 0, 30, 40])
  })

  it('returns the detected mask when nothing was painted', () => {
    const detected = mask([10, 20])
    expect(withCorrections(detected, mask([255, 0]), null)).toBe(detected)
  })

  it('fits corrections from a mask of another size', () => {
    const merged = withCorrections(mask([0, 0, 0, 0], 2), { width: 4, height: 4, values: new Uint8ClampedArray(16).fill(255) }, { width: 4, height: 4, values: new Uint8ClampedArray(16).fill(255) })
    expect(Array.from(merged.values)).toEqual([255, 255, 255, 255])
  })
})
