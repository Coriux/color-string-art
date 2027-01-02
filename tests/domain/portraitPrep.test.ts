import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import {
  decontaminateEdges,
  defaultPortraitPrep,
  portraitPrep,
  portraitPresets,
  prepParameters,
  stylizeSubject,
  withPreset,
} from '../../src/domain/portraitPrep.ts'
import type { PrepImage, PrepParameters } from '../../src/domain/portraitPrep.ts'

const fixture = (name: string): string => join(process.cwd(), 'tests', 'fixtures', name)

const galleryParameters: PrepParameters = {
  backgroundGray: 108 / 255,
  outlineStrength: 0.55,
  largeContrast: 0.7,
  detailContrast: 0.5,
  bilateralPasses: 2,
  highlightProtection: 0,
}

const loadPrepImage = async (file: string): Promise<PrepImage> => {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const pixelCount = info.width * info.height
  const rgb = new Float32Array(pixelCount * 3)
  const alpha = new Float32Array(pixelCount)
  for (let index = 0; index < pixelCount; index++) {
    alpha[index] = data[index * 4 + 3] / 255
    for (let channel = 0; channel < 3; channel++) rgb[index * 3 + channel] = data[index * 4 + channel] / 255
  }
  return { size: info.width, rgb, alpha }
}

const discImage = (size: number, radius: number, color: [number, number, number]): PrepImage => {
  const rgb = new Float32Array(size * size * 3)
  const alpha = new Float32Array(size * size)
  const center = size / 2
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = y * size + x
      const inside = Math.hypot(x + 0.5 - center, y + 0.5 - center) <= radius
      alpha[index] = inside ? 1 : 0
      rgb.set(inside ? color : [0.9, 0.1, 0.1], index * 3)
    }
  }
  return { size, rgb, alpha }
}

const distanceToEdge = (size: number, radius: number, x: number, y: number): number =>
  Math.abs(Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) - radius)

describe('stylizeSubject', () => {
  it('matches the gallery Yoda prep within two levels', async () => {
    const input = await loadPrepImage(fixture('portrait-prep-input.png'))
    const { data: expected } = await sharp(fixture('portrait-prep-expected.png')).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const output = stylizeSubject(input, galleryParameters)
    let largestDifference = 0
    for (let index = 0; index < input.size * input.size; index++) {
      for (let channel = 0; channel < 3; channel++) {
        largestDifference = Math.max(largestDifference, Math.abs(output[index * 4 + channel] - expected[index * 3 + channel]))
      }
      expect(output[index * 4 + 3]).toBe(255)
    }
    expect(largestDifference).toBeLessThanOrEqual(2)
  })

  it('paints the chosen gray exactly outside the subject away from the edge', () => {
    const size = 120
    const radius = 36
    const output = stylizeSubject(discImage(size, radius, [0.6, 0.5, 0.4]), { ...galleryParameters, backgroundGray: 90 / 255 })
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const outside = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) > radius
        if (!outside || distanceToEdge(size, radius, x, y) < size * 0.03) continue
        const offset = (y * size + x) * 4
        expect([output[offset], output[offset + 1], output[offset + 2]]).toEqual([90, 90, 90])
      }
    }
  })

  it('darkens only along the subject edge', () => {
    const size = 120
    const radius = 36
    const image = discImage(size, radius, [0.6, 0.5, 0.4])
    const withOutline = stylizeSubject(image, galleryParameters)
    const withoutOutline = stylizeSubject(image, { ...galleryParameters, outlineStrength: 0 })
    let darkenedNearEdge = 0
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const offset = (y * size + x) * 4
        const difference = withoutOutline[offset] - withOutline[offset]
        expect(difference).toBeGreaterThanOrEqual(0)
        if (distanceToEdge(size, radius, x, y) > size * 0.03) expect(difference).toBe(0)
        else if (difference > 10) darkenedNearEdge++
      }
    }
    expect(darkenedNearEdge).toBeGreaterThan(2 * radius)
  })

  it('clips fewer highlights with highlight protection', async () => {
    const input = await loadPrepImage(fixture('portrait-prep-input.png'))
    const clippedCount = (output: Uint8ClampedArray): number => {
      let count = 0
      for (let index = 0; index < input.size * input.size; index++) {
        if (input.alpha[index] < 0.99) continue
        for (let channel = 0; channel < 3; channel++) if (output[index * 4 + channel] >= 254 || output[index * 4 + channel] <= 1) count++
      }
      return count
    }
    const unprotected = clippedCount(stylizeSubject(input, galleryParameters))
    const protectedCount = clippedCount(stylizeSubject(input, { ...galleryParameters, highlightProtection: 0.8 }))
    expect(unprotected).toBeGreaterThan(100)
    expect(protectedCount).toBeLessThan(unprotected * 0.5)
  })
})

describe('decontaminateEdges', () => {
  it('recovers the foreground color of soft edge pixels', () => {
    const size = 100
    const foreground = [0.8, 0.2, 0.1]
    const background = [0.1, 0.1, 0.9]
    const rgb = new Float32Array(size * size * 3)
    const alpha = new Float32Array(size * size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const index = y * size + x
        const coverage = Math.min(1, Math.max(0, (x - 40) / 20))
        alpha[index] = coverage
        for (let channel = 0; channel < 3; channel++) rgb[index * 3 + channel] = coverage * foreground[channel] + (1 - coverage) * background[channel]
      }
    }
    const cleaned = decontaminateEdges({ size, rgb, alpha })
    for (let x = 43; x < 58; x++) {
      const index = 50 * size + x
      for (let channel = 0; channel < 3; channel++) expect(cleaned[index * 3 + channel]).toBeCloseTo(foreground[channel], 2)
    }
    expect(cleaned[50 * size * 3]).toBeCloseTo(background[0], 5)
  })
})

describe('portraitPrep', () => {
  it('returns an opaque RGBA image with the gray background', () => {
    const size = 60
    const output = portraitPrep(discImage(size, 15, [0.5, 0.5, 0.5]), { ...defaultPortraitPrep, enabled: true, backgroundGray: 120 })
    expect(output.length).toBe(size * size * 4)
    expect([output[0], output[1], output[2], output[3]]).toEqual([120, 120, 120, 255])
  })
})

describe('prepParameters', () => {
  it('maps the user settings onto the gallery values', () => {
    const parameters = prepParameters({ ...defaultPortraitPrep, backgroundGray: 108, outlineStrength: 55, localContrast: 70, smoothing: 'strong' })
    expect(parameters.backgroundGray).toBeCloseTo(108 / 255)
    expect(parameters.outlineStrength).toBeCloseTo(0.55)
    expect(parameters.largeContrast).toBeCloseTo(0.7)
    expect(parameters.detailContrast).toBeCloseTo(0.5)
    expect(parameters.bilateralPasses).toBe(2)
  })

  it('uses zero, one or two smoothing passes', () => {
    expect(prepParameters({ ...defaultPortraitPrep, smoothing: 'off' }).bilateralPasses).toBe(0)
    expect(prepParameters({ ...defaultPortraitPrep, smoothing: 'light' }).bilateralPasses).toBe(1)
  })

  it('protects highlights more for animals than for portraits', () => {
    const portrait = prepParameters({ ...defaultPortraitPrep, preset: 'portrait' }).highlightProtection
    const animal = prepParameters({ ...defaultPortraitPrep, preset: 'animal' }).highlightProtection
    expect(portrait).toBeGreaterThan(0)
    expect(animal).toBeGreaterThan(portrait)
  })
})

describe('presets', () => {
  it('starts switched off with the portrait preset, gray 108 and subject marked important', () => {
    expect(defaultPortraitPrep).toMatchObject({ enabled: false, preset: 'portrait', backgroundGray: 108, markSubjectImportant: true })
  })

  it('applies a preset but keeps the switches', () => {
    const next = withPreset({ ...defaultPortraitPrep, enabled: true, markSubjectImportant: false, backgroundGray: 30 }, 'animal')
    expect(next).toEqual({ ...portraitPresets.animal, preset: 'animal', enabled: true, markSubjectImportant: false })
  })

  it('tames contrast for animals and paintings', () => {
    expect(portraitPresets.animal.localContrast).toBeLessThan(portraitPresets.portrait.localContrast)
    expect(portraitPresets.painting.localContrast).toBeLessThan(portraitPresets.portrait.localContrast)
  })
})
