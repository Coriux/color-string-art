import { describe, expect, it } from 'vitest'
import {
  adjustmentLimits,
  applyAdjustments,
  isNeutralAdjustments,
  neutralAdjustments,
  withAdjustment,
  type ImageAdjustments,
} from '../../src/domain/imageAdjustments.ts'
import { linearToSrgb, srgbToLinear } from '../../src/engine/color.ts'

const fromSrgb = (...pixels: [number, number, number][]): Float32Array =>
  Float32Array.from(pixels.flat().map((value) => srgbToLinear(value)))

const toSrgb = (target: Float32Array): number[] => Array.from(target, (value) => linearToSrgb(value))

const enabled = (changes: Partial<ImageAdjustments>): ImageAdjustments => ({ ...neutralAdjustments, enabled: true, ...changes })

const chroma = (red: number, green: number, blue: number): number => Math.max(red, green, blue) - Math.min(red, green, blue)

describe('applyAdjustments', () => {
  it('returns an identical copy when disabled, even with non-neutral values', () => {
    const target = fromSrgb([0.2, 0.5, 0.8])
    const adjusted = applyAdjustments(target, { ...neutralAdjustments, contrast: 80, whitePoint: 60 })
    expect(adjusted).not.toBe(target)
    expect(Array.from(adjusted)).toEqual(Array.from(target))
  })

  it('returns an identical copy when enabled but neutral', () => {
    const target = fromSrgb([0.2, 0.5, 0.8], [0.9, 0.1, 0.4])
    const adjusted = applyAdjustments(target, enabled({}))
    expect(adjusted).not.toBe(target)
    expect(Array.from(adjusted)).toEqual(Array.from(target))
  })

  it('does not mutate the input', () => {
    const target = fromSrgb([0.3, 0.6, 0.7])
    const before = Array.from(target)
    applyAdjustments(target, enabled({ contrast: 50, saturation: 40, brightness: 10 }))
    expect(Array.from(target)).toEqual(before)
  })

  it('white point turns a light gray photo background into pure white', () => {
    const adjusted = toSrgb(applyAdjustments(fromSrgb([0.85, 0.85, 0.85], [0.4, 0.4, 0.4]), enabled({ whitePoint: 85 })))
    expect(adjusted[0]).toBeCloseTo(1, 4)
    expect(adjusted[1]).toBeCloseTo(1, 4)
    expect(adjusted[2]).toBeCloseTo(1, 4)
    expect(adjusted[3]).toBeCloseTo(0.4 / 0.85, 4)
  })

  it('black point turns dark gray into pure black and stretches the rest', () => {
    const adjusted = toSrgb(applyAdjustments(fromSrgb([0.15, 0.15, 0.15], [0.6, 0.6, 0.6]), enabled({ blackPoint: 20 })))
    expect(adjusted[0]).toBeCloseTo(0, 4)
    expect(adjusted[3]).toBeCloseTo((0.6 - 0.2) / 0.8, 4)
  })

  it('brightness adds to every channel in sRGB space', () => {
    const adjusted = toSrgb(applyAdjustments(fromSrgb([0.3, 0.4, 0.5]), enabled({ brightness: 20 })))
    expect(adjusted[0]).toBeCloseTo(0.5, 4)
    expect(adjusted[1]).toBeCloseTo(0.6, 4)
    expect(adjusted[2]).toBeCloseTo(0.7, 4)
  })

  it('saturation 100 doubles the chroma around the luma', () => {
    const adjusted = toSrgb(applyAdjustments(fromSrgb([0.6, 0.5, 0.5]), enabled({ saturation: 100 })))
    expect(chroma(adjusted[0], adjusted[1], adjusted[2])).toBeCloseTo(0.2, 4)
  })

  it('saturation clamps channels to the valid range', () => {
    const adjusted = toSrgb(applyAdjustments(fromSrgb([1, 0.05, 0.05]), enabled({ saturation: 100 })))
    expect(Math.max(...adjusted)).toBeLessThanOrEqual(1 + 1e-6)
    expect(Math.min(...adjusted)).toBeGreaterThanOrEqual(0)
    expect(adjusted[0]).toBeCloseTo(1, 4)
  })

  it('saturation -100 turns a color into gray', () => {
    const adjusted = toSrgb(applyAdjustments(fromSrgb([0.8, 0.2, 0.4]), enabled({ saturation: -100 })))
    expect(chroma(adjusted[0], adjusted[1], adjusted[2])).toBeCloseTo(0, 4)
  })

  it('contrast increases the distance from mid gray monotonically', () => {
    const grays = [0.1, 0.3, 0.5, 0.7, 0.9].map((value) => [value, value, value] as [number, number, number])
    const distances = [0, 25, 50, 100].map((contrast) => {
      const adjusted = toSrgb(applyAdjustments(fromSrgb(...grays), enabled({ contrast })))
      return Math.abs(adjusted[3] - 0.5)
    })
    for (let index = 1; index < distances.length; index++) expect(distances[index]).toBeGreaterThan(distances[index - 1])
    const ramp = toSrgb(applyAdjustments(fromSrgb(...grays), enabled({ contrast: 60 })))
    for (let index = 3; index < ramp.length; index += 3) expect(ramp[index]).toBeGreaterThanOrEqual(ramp[index - 3])
  })

  it('negative contrast pulls values toward mid gray', () => {
    const adjusted = toSrgb(applyAdjustments(fromSrgb([0.1, 0.1, 0.1]), enabled({ contrast: -50 })))
    expect(adjusted[0]).toBeCloseTo(0.3, 4)
  })
})

describe('isNeutralAdjustments', () => {
  it('treats disabled adjustments as neutral', () => {
    expect(isNeutralAdjustments(neutralAdjustments)).toBe(true)
    expect(isNeutralAdjustments({ ...neutralAdjustments, contrast: 30 })).toBe(true)
    expect(isNeutralAdjustments(enabled({}))).toBe(true)
    expect(isNeutralAdjustments(enabled({ saturation: 10 }))).toBe(false)
  })
})

describe('withAdjustment', () => {
  it('clamps values to their slider range', () => {
    expect(withAdjustment(neutralAdjustments, 'contrast', 500).contrast).toBe(adjustmentLimits.contrast.max)
    expect(withAdjustment(neutralAdjustments, 'brightness', -90).brightness).toBe(adjustmentLimits.brightness.min)
  })

  it('keeps the black point more than 10 below the white point', () => {
    const lowWhite = withAdjustment({ ...neutralAdjustments, blackPoint: 45 }, 'whitePoint', 50)
    expect(lowWhite.whitePoint).toBeGreaterThan(lowWhite.blackPoint + 10)
    const highBlack = withAdjustment({ ...neutralAdjustments, whitePoint: 55 }, 'blackPoint', 50)
    expect(highBlack.blackPoint).toBeLessThan(highBlack.whitePoint - 10)
    expect(highBlack.whitePoint).toBe(55)
  })
})
