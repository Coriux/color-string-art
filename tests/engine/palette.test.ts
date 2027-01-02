import { describe, expect, it } from 'vitest'
import { hexToLinearRgb } from '../../src/engine/color.ts'
import { sortLightToDark, suggestPalette } from '../../src/engine/palette.ts'
import { applyAdjustments, neutralAdjustments } from '../../src/domain/imageAdjustments.ts'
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

const prepGray = hexToLinearRgb('#6C6C6C')

function buildPreppedPortraitTarget(backgroundWeight = 1) {
  const skinLight = hexToLinearRgb('#F2C890')
  const skinShadow = hexToLinearRgb('#8A5A38')
  const lips = hexToLinearRgb('#B5483A')
  const turbanBlue = hexToLinearRgb('#56688C')
  const cloth = hexToLinearRgb('#C9A24A')
  const shadow = hexToLinearRgb('#1A1A1A')
  const isSubject = (x: number, y: number) => x >= 16 && x < 48 && y >= 12
  return buildTarget(
    (x, y) => {
      if (!isSubject(x, y)) return prepGray
      if (y < 20 && x < 30) return turbanBlue
      if (x >= 42) return shadow
      if (y >= 54) return cloth
      if (y >= 44 && y < 47 && x >= 24 && x < 34) return lips
      return mixColors(skinLight, skinShadow, (x - 16) / 26)
    },
    resolution,
    (x, y) => (isSubject(x, y) ? 4 : backgroundWeight),
  )
}

const saturated = (target: Float32Array) => applyAdjustments(target, { ...neutralAdjustments, enabled: true, saturation: 100 })

const vividIds = (
  target: Float32Array,
  weights: Float32Array,
  count: number,
  { locked = [], excluded = [], saturation = 0 }: { locked?: string[]; excluded?: string[]; saturation?: number } = {},
) => {
  const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, count, locked, excluded, { vivid: true, saturation })
  expect(palette).toEqual(sortLightToDark(palette))
  return palette.map((thread) => thread.id)
}

const mutedIds = ['weiss', 'hellgrau', 'dunkelgrau', 'beige', 'braun']
const darkIds = ['schwarz', 'dunkelgrau', 'braun', 'dunkelblau', 'bordeaux', 'violett', 'dunkelgruen']
const greenIds = ['grasgruen', 'dunkelgruen', 'mint', 'tuerkis']
const blueIds = ['dunkelblau', 'royalblau', 'himmelblau']

describe('suggestPalette with vivid colors', () => {
  it('a prepped portrait gets yellow, red, blue and black although the normal suggestion is nearly gray', () => {
    const { target, weights } = buildPreppedPortraitTarget()
    const normal = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4).map((thread) => thread.id)
    expect(normal.filter((id) => blueIds.includes(id) || id === 'rot')).toEqual([])
    const ids = vividIds(saturated(target), weights, 4, { saturation: 100 })
    expect(ids).toHaveLength(4)
    expect(ids).toEqual(expect.arrayContaining(['goldgelb', 'rot', 'schwarz']))
    expect(ids.filter((id) => blueIds.includes(id))).toHaveLength(1)
  })

  it('the gray prep background does not influence the colors', () => {
    const light = buildPreppedPortraitTarget(1)
    const heavy = buildPreppedPortraitTarget(50)
    expect(vividIds(heavy.target, heavy.weights, 4)).toEqual(vividIds(light.target, light.weights, 4))
  })

  it.each([3, 4, 5])('has exactly one dark thread and no muted thread for count %i', (count) => {
    const { target, weights } = buildPreppedPortraitTarget()
    const ids = vividIds(target, weights, count)
    expect(ids).toHaveLength(count)
    expect(ids.filter((id) => darkIds.includes(id))).toEqual(['schwarz'])
    expect(ids.filter((id) => mutedIds.includes(id))).toEqual([])
  })

  it.each([3, 4, 5, 6])('never suggests green for a picture without green at count %i', (count) => {
    const { target, weights } = buildPreppedPortraitTarget()
    expect(vividIds(target, weights, count).filter((id) => greenIds.includes(id))).toEqual([])
  })

  it('suggests green when the picture contains green', () => {
    const { target, weights } = buildTarget((x) => hexToLinearRgb(x < 30 ? '#C8102E' : x < 50 ? '#4A8F45' : '#808080'))
    const ids = vividIds(target, weights, 3)
    expect(ids).toEqual(expect.arrayContaining(['rot', 'grasgruen', 'schwarz']))
  })

  it('a sunset from yellow over orange to red gets those three colors instead of two yellows', () => {
    const { target, weights } = buildTarget((_x, y) => {
      if (y < 36) return orange
      if (y < 59) return mixColors(hexToLinearRgb('#F7D200'), hexToLinearRgb('#F2B200'), (y - 36) / 22)
      return hexToLinearRgb('#A04030')
    })
    const ids = vividIds(target, weights, 4)
    expect(ids).toEqual(expect.arrayContaining(['orange', 'rot', 'schwarz']))
    expect(ids.filter((id) => ['gelb', 'goldgelb'].includes(id))).toHaveLength(1)
  })

  it('ignores a hue that covers only a few pixels', () => {
    const { target, weights } = buildTarget((x, y) => hexToLinearRgb(x < 2 && y < 8 ? '#3A9A3A' : x < 40 ? '#C8102E' : '#1F4FB4'))
    expect(vividIds(target, weights, 4).filter((id) => greenIds.includes(id))).toEqual([])
  })

  it('a picture with one hue family gets several threads of that family before gray and never a foreign hue', () => {
    const { target, weights } = buildTarget((x, y) => mixColors(hexToLinearRgb('#1F4FB4'), hexToLinearRgb('#9CC8EC'), (x + y) / 126))
    expect(vividIds(target, weights, 3)).toEqual(['himmelblau', 'royalblau', 'schwarz'])
    expect(vividIds(target, weights, 4)).toEqual(['himmelblau', 'royalblau', 'dunkelblau', 'schwarz'])
    const ids = vividIds(target, weights, 5)
    expect(ids.filter((id) => ![...blueIds, 'schwarz'].includes(id) && !mutedIds.includes(id))).toEqual([])
  })

  it('keeps locked threads and leaves out excluded ones', () => {
    const { target, weights } = buildPreppedPortraitTarget()
    const ids = vividIds(target, weights, 4, { locked: ['grasgruen'], excluded: ['royalblau'] })
    expect(ids).toHaveLength(4)
    expect(ids).toContain('grasgruen')
    expect(ids).toContain('schwarz')
    expect(ids).not.toContain('royalblau')
  })

  it.each(['dunkelgrau', 'dunkelblau', 'braun'])('a locked dark thread (%s) is the one dark thread', (lockedId) => {
    const { target, weights } = buildPreppedPortraitTarget()
    const ids = vividIds(target, weights, 4, { locked: [lockedId] })
    expect(ids).toHaveLength(4)
    expect(ids.filter((id) => darkIds.includes(id))).toEqual([lockedId])
  })

  it('uses Dark gray, then a dark color that fits, when Black is excluded', () => {
    const { target, weights } = buildPreppedPortraitTarget()
    expect(vividIds(target, weights, 4, { excluded: ['schwarz'] })).toContain('dunkelgrau')
    expect(vividIds(target, weights, 4, { excluded: ['schwarz', 'dunkelgrau'] })).toContain('dunkelblau')
  })

  it('returns only the locked threads when they already fill the palette', () => {
    const { target, weights } = buildPreppedPortraitTarget()
    expect(vividIds(target, weights, 2, { locked: ['rot', 'goldgelb'] })).toEqual(['goldgelb', 'rot'])
  })

  it('fills the palette when the library has too few fitting threads', () => {
    const { target, weights } = buildTarget(() => hexToLinearRgb('#C8102E'))
    const library = defaultThreadLibrary.filter((thread) => ['rot', 'grasgruen', 'beige'].includes(thread.id))
    const palette = suggestPalette(target, weights, resolution, library, white, 3, [], [], { vivid: true })
    expect(palette).toHaveLength(3)
  })

  it('behaves exactly like the normal suggestion when vivid is off, whatever the saturation', () => {
    const { target, weights } = buildVermeerLikeTarget()
    const normal = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4)
    expect(suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4, [], [], { vivid: false, saturation: 100 })).toEqual(normal)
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
  it.each([3, 4, 5, 6])('grayscale target with count %i gets no chromatic thread with or without vivid colors', (count) => {
    const { target, weights } = buildGrayscalePortraitTarget()
    for (const vivid of [false, true]) {
      const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, count, [], [], { vivid })
      expect(palette).toHaveLength(count)
      expect(palette.map((thread) => thread.id).filter((id) => !neutralCompatibleIds.includes(id))).toEqual([])
    }
  })

  it('a black-and-white photo with slight sepia and JPEG-like noise counts as neutral', () => {
    const { target, weights } = buildGrayscalePortraitTarget([1, 0.9, 0.72], 0.03)
    for (const vivid of [false, true]) {
      const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 5, [], [], { vivid })
      expect(palette.map((thread) => thread.id).filter((id) => !neutralCompatibleIds.includes(id))).toEqual([])
    }
  })

  it('keeps a locked chromatic thread on a neutral image', () => {
    const { target, weights } = buildGrayscalePortraitTarget()
    const palette = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, 4, ['rot'], [], { vivid: true })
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
    expect(vividIds(target, weights, 4)).toContain('rot')
  })

  it('a saturation of +100 does not turn a sepia photo into a colored one', () => {
    const { target, weights } = buildGrayscalePortraitTarget([1, 0.9, 0.72], 0.03)
    const ids = vividIds(saturated(target), weights, 5, { saturation: 100 })
    expect(ids.filter((id) => !neutralCompatibleIds.includes(id))).toEqual([])
  })

  it.each([
    [2, 'dunkelgrau,schwarz'],
    [3, 'braun,dunkelgrau,schwarz'],
    [4, 'beige,braun,dunkelgrau,schwarz'],
    [5, 'beige,royalblau,braun,dunkelgrau,schwarz'],
  ])('normal suggestion for a Vermeer-like target with count %i stays as before', (count, normalIds) => {
    const { target, weights } = buildVermeerLikeTarget()
    const normal = suggestPalette(target, weights, resolution, defaultThreadLibrary, white, count)
    expect(normal.map((thread) => thread.id).join(',')).toBe(normalIds)
  })
})
