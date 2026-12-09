import type { Rgb } from './types.ts'

export function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)
}

export function linearToSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055
}

export function hexToLinearRgb(hex: string): Rgb {
  const digits = hex.replace('#', '')
  const channel = (offset: number) =>
    srgbToLinear(parseInt(digits.slice(offset, offset + 2), 16) / 255)
  return [channel(0), channel(2), channel(4)]
}

export function linearRgbToHex(color: Rgb): string {
  const channel = (value: number) =>
    Math.round(Math.min(1, Math.max(0, linearToSrgb(value))) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${channel(color[0])}${channel(color[1])}${channel(color[2])}`
}

export function linearRgbToOklabInto(out: Float64Array, r: number, g: number, b: number): void {
  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const medium = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  out[0] = 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short
  out[1] = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short
  out[2] = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short
}

export function linearRgbToOklab(color: Rgb): Rgb {
  const out = new Float64Array(3)
  linearRgbToOklabInto(out, color[0], color[1], color[2])
  return [out[0], out[1], out[2]]
}

export function relativeLuminance(color: Rgb): number {
  return 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2]
}
