import { expect, test } from 'vitest'
import {
  hexToLinearRgb,
  linearRgbToHex,
  linearRgbToOklab,
  linearToSrgb,
  relativeLuminance,
  srgbToLinear,
} from '../../src/engine/color.ts'

test('srgb round trip', () => {
  expect(linearToSrgb(srgbToLinear(0.5))).toBeCloseTo(0.5, 6)
  expect(srgbToLinear(0)).toBe(0)
  expect(srgbToLinear(1)).toBeCloseTo(1, 10)
  expect(srgbToLinear(0.5)).toBeCloseTo(0.214, 3)
})

test('oklab of white and black', () => {
  const [lightness, a, b] = linearRgbToOklab([1, 1, 1])
  expect(lightness).toBeCloseTo(1, 3)
  expect(a).toBeCloseTo(0, 3)
  expect(b).toBeCloseTo(0, 3)
  expect(linearRgbToOklab([0, 0, 0])[0]).toBeCloseTo(0, 6)
})

test('hex round trip and parsing', () => {
  expect(linearRgbToHex(hexToLinearRgb('#E0A030'))).toBe('#e0a030')
  expect(hexToLinearRgb('#ffffff')).toEqual([1, 1, 1])
  expect(hexToLinearRgb('#000000')).toEqual([0, 0, 0])
})

test('relative luminance orders white above black and matches weights', () => {
  expect(relativeLuminance([1, 1, 1])).toBeCloseTo(1, 6)
  expect(relativeLuminance([0, 0, 0])).toBe(0)
  expect(relativeLuminance([0, 1, 0])).toBeCloseTo(0.7152, 4)
})
