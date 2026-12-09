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
