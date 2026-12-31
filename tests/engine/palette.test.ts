import { describe, expect, it } from 'vitest'
import { hexToLinearRgb } from '../../src/engine/color.ts'
import { sortLightToDark, suggestPalette } from '../../src/engine/palette.ts'
import { defaultThreadLibrary } from '../../src/domain/threadLibrary.ts'
import type { Rgb } from '../../src/engine/types.ts'

const resolution = 64

function buildTarget(
  colorAt: (x: number, y: number) => Rgb,
  size = resolution,
  weightAt: (x: number, y: number) => number = () => 1,
) {
  const target = new Float32Array(size * size * 3)
  const weights = new Float32Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      target.set(colorAt(x, y), (y * size + x) * 3)
      weights[y * size + x] = weightAt(x, y)
    }
  }
  return { target, weights }
}

const white: Rgb = [1, 1, 1]
const orange = hexToLinearRgb('#F07800')

describe('suggestPalette', () => {
  it('orange-and-white target suggests Orange first and never White on white background', () => {
    const { target, weights } = buildTarget((x) => (x < resolution / 2 ? orange : white))
    const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 3)
    expect(palette.map((thread) => thread.id)).toContain('orange')
    expect(palette.map((thread) => thread.id)).not.toContain('weiss')
    const single = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 1)
    expect(single[0].id).toBe('orange')
  })

  it('locked threads are always included, excluded never', () => {
    const { target, weights } = buildTarget((x) => (x < resolution / 2 ? orange : white))
    const palette = suggestPalette(
      target,
      weights,
      resolution,
      defaultThreadLibrary,
      white,
      3,
      ['violett'],
      ['orange'],
    )
    const ids = palette.map((thread) => thread.id)
    expect(ids).toContain('violett')
    expect(ids).not.toContain('orange')
  })

  it('result is sorted light to dark and has exactly count entries', () => {
    const { target, weights } = buildTarget((x, y) =>
      hexToLinearRgb(x < 32 ? (y < 32 ? '#1B2A6B' : '#C8102E') : '#3A9A3A'),
    )
    const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4)
    expect(palette).toHaveLength(4)
    expect(palette).toEqual(sortLightToDark(palette))
  })

  it('returns exactly count entries even when the target gives no gain', () => {
    const { target, weights } = buildTarget(() => white)
    const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 5)
    expect(palette).toHaveLength(5)
    expect(palette.map((thread) => thread.id)).not.toContain('weiss')
  })

  it('returns only the locked threads when more are locked than count', () => {
    const { target, weights } = buildTarget(() => orange)
    const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 1, ['rot', 'braun'])
    expect(palette.map((thread) => thread.id).sort()).toEqual(['braun', 'rot'])
  })

  it('downscales targets larger than 64 pixels across the whole image', () => {
    const size = 128
    const { target, weights } = buildTarget((x) => (x < size / 2 ? white : orange), size)
    const palette = suggestPalette(target, weights, size, defaultThreadLibrary, white, 1)
    expect(palette[0].id).toBe('orange')
  })

  it('ignores weight-0 regions of a distinct color', () => {
    const size = 128
    const royalBlue = hexToLinearRgb('#1F4FB4')
    const { target, weights } = buildTarget(
      (x) => (x < size / 4 ? orange : royalBlue),
      size,
      (x) => (x < size / 4 ? 1 : 0),
    )
    const palette = suggestPalette(target, weights, size, defaultThreadLibrary, white, 1)
    expect(palette[0].id).toBe('orange')
  })
})

const mixColors = (from: Rgb, to: Rgb, share: number): Rgb => [
  from[0] + (to[0] - from[0]) * share,
  from[1] + (to[1] - from[1]) * share,
  from[2] + (to[2] - from[2]) * share,
]

function buildVermeerLikeTarget() {
  const black = hexToLinearRgb('#121212')
  const gray = hexToLinearRgb('#555555')
  const shadow = hexToLinearRgb('#5E4A38')
  const skin = hexToLinearRgb('#D8C29C')
  const turbanBlue = hexToLinearRgb('#2A4F9A')
  const ochre = hexToLinearRgb('#E0B430')
  return buildTarget((x, y) => {
    if (x >= 36 && x < 44 && y >= 6 && y < 14) return turbanBlue
    if (x >= 50 && x < 56 && y >= 48 && y < 54) return ochre
    if (x < 32) return mixColors(black, gray, y / (resolution - 1))
    return mixColors(shadow, skin, (x - 32) / 31)
  })
}

const blueThreadIds = ['dunkelblau', 'royalblau', 'himmelblau']
const darkNeutralIds = ['schwarz', 'dunkelgrau']
const chromaticThreadIds = defaultThreadLibrary
  .filter((thread) => !['weiss', 'schwarz', 'dunkelgrau', 'hellgrau', 'beige', 'braun', 'dunkelgruen'].includes(thread.id))
  .map((thread) => thread.id)

describe('suggestPalette in colorful mode', () => {
  it('Vermeer-like target: normal mode omits the small blue region, colorful mode includes a blue thread', () => {
    const { target, weights } = buildVermeerLikeTarget()
    const normal = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4)
    const colorful = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4, [], [], { colorful: true })
    expect(normal.some((thread) => blueThreadIds.includes(thread.id))).toBe(false)
    expect(colorful.some((thread) => blueThreadIds.includes(thread.id))).toBe(true)
    expect(colorful).toHaveLength(4)
    expect(colorful).toEqual(sortLightToDark(colorful))
  })

  it.each([2, 3, 4, 5])('picks at least min(2, count - 1) chromatic threads for count %i', (count) => {
    const { target, weights } = buildVermeerLikeTarget()
    const colorful = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, count, [], [], { colorful: true })
    expect(colorful).toHaveLength(count)
    const chromaticCount = colorful.filter((thread) => chromaticThreadIds.includes(thread.id)).length
    expect(chromaticCount).toBeGreaterThanOrEqual(Math.min(2, count - 1))
  })

  it('uses only one of Black and Dark gray when count is at most 4', () => {
    const { target, weights } = buildVermeerLikeTarget()
    const normal = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4)
    expect(normal.filter((thread) => darkNeutralIds.includes(thread.id))).toHaveLength(2)
    const colorful = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4, [], [], { colorful: true })
    expect(colorful.filter((thread) => darkNeutralIds.includes(thread.id)).length).toBeLessThanOrEqual(1)
  })

  it('treats only gray-like threads as the single dark neutral, so Brown may join Black', () => {
    const { target, weights } = buildTarget((x) =>
      hexToLinearRgb(x < 16 ? '#151515' : x < 32 ? '#6B4226' : x < 48 ? '#C8102E' : '#1F4FB4'),
    )
    const colorful = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4, [], [], { colorful: true })
    expect(colorful.map((thread) => thread.id)).toEqual(expect.arrayContaining(['braun', 'schwarz']))
  })

  it('halves the gain of hues close to an already chosen thread so a distinct hue wins', () => {
    const royalBlue = hexToLinearRgb('#1F4FB4')
    const navy = hexToLinearRgb('#1B2A6B')
    const skyBlue = hexToLinearRgb('#4FA3E0')
    const { target, weights } = buildTarget((x, y) => {
      if (x >= 48 && y >= 48) return orange
      if (x < 22) return royalBlue
      if (x < 43) return navy
      return skyBlue
    })
    const normal = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 3)
    const colorful = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 3, [], [], { colorful: true })
    expect(normal.map((thread) => thread.id)).not.toContain('orange')
    expect(colorful.map((thread) => thread.id)).toContain('orange')
  })

  it('still respects locked and excluded threads', () => {
    const { target, weights } = buildVermeerLikeTarget()
    const colorful = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4, ['dunkelgrau'], ['royalblau'], {
      colorful: true,
    })
    const ids = colorful.map((thread) => thread.id)
    expect(colorful).toHaveLength(4)
    expect(ids).toContain('dunkelgrau')
    expect(ids).not.toContain('royalblau')
    expect(ids).not.toContain('schwarz')
    expect(colorful).toEqual(sortLightToDark(colorful))
  })

  it('behaves exactly like the normal suggestion when colorful is off', () => {
    const { target, weights } = buildVermeerLikeTarget()
    const normal = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4)
    expect(suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4, [], [], { colorful: false })).toEqual(normal)
  })
})

const neutralCompatibleIds = ['weiss', 'schwarz', 'dunkelgrau', 'hellgrau', 'beige', 'braun']

function buildGrayscalePortraitTarget(tint: Rgb = [1, 1, 1], noise = 0) {
  return buildTarget((x, y) => {
    const distance = Math.hypot(x - 32, y - 30)
    const pseudoRandom = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1
    const gray = y > 50 ? 0.05 : distance < 16 ? 0.35 + 0.4 * (((x + y) % 9) / 8) : 0.85
    const value = Math.pow(Math.min(1, Math.max(0, gray + noise * pseudoRandom)), 2.2)
    return [value * tint[0], value * tint[1], value * tint[2]]
  })
}

describe('suggestPalette for neutral images', () => {
  it.each([3, 4, 5, 6])('grayscale target with count %i gets no chromatic thread in normal or colorful mode', (count) => {
    const { target, weights } = buildGrayscalePortraitTarget()
    for (const colorful of [false, true]) {
      const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, count, [], [], { colorful })
      expect(palette).toHaveLength(count)
      expect(palette.map((thread) => thread.id).filter((id) => !neutralCompatibleIds.includes(id))).toEqual([])
    }
  })

  it('a black-and-white photo with slight sepia and JPEG-like noise counts as neutral', () => {
    const { target, weights } = buildGrayscalePortraitTarget([1, 0.9, 0.72], 0.03)
    for (const colorful of [false, true]) {
      const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 5, [], [], { colorful })
      expect(palette.map((thread) => thread.id).filter((id) => !neutralCompatibleIds.includes(id))).toEqual([])
    }
  })

  it('keeps a locked chromatic thread on a neutral image', () => {
    const { target, weights } = buildGrayscalePortraitTarget()
    const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4, ['rot'], [], { colorful: true })
    const ids = palette.map((thread) => thread.id)
    expect(ids).toContain('rot')
    expect(ids.filter((id) => id !== 'rot' && !neutralCompatibleIds.includes(id))).toEqual([])
  })

  it('a grayscale image with a clear colored accent is not treated as neutral', () => {
    const red = hexToLinearRgb('#C8102E')
    const { target, weights } = buildTarget((x, y) => {
      if (x >= 40 && x < 56 && y >= 8 && y < 24) return red
      const value = Math.pow(x / 63, 2.2)
      return [value, value, value]
    })
    const colorful = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4, [], [], { colorful: true })
    expect(colorful.map((thread) => thread.id)).toContain('rot')
  })

  it.each([
    [2, 'dunkelgrau,schwarz', 'dunkelgrau,dunkelblau'],
    [3, 'braun,dunkelgrau,schwarz', 'dunkelgrau,bordeaux,dunkelblau'],
    [4, 'beige,braun,dunkelgrau,schwarz', 'goldgelb,braun,dunkelgrau,dunkelblau'],
    [5, 'beige,royalblau,braun,dunkelgrau,schwarz', 'goldgelb,royalblau,braun,dunkelgrau,schwarz'],
  ])('colorful Vermeer-like target with count %i keeps its previous suggestion', (count, normalIds, colorfulIds) => {
    const { target, weights } = buildVermeerLikeTarget()
    const normal = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, count)
    const colorful = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, count, [], [], { colorful: true })
    expect(normal.map((thread) => thread.id).join(',')).toBe(normalIds)
    expect(colorful.map((thread) => thread.id).join(',')).toBe(colorfulIds)
  })
})
