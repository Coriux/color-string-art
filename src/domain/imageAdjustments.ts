import { linearToSrgb, srgbToLinear } from '../engine/color.ts'

export interface ImageAdjustments {
  enabled: boolean
  brightness: number
  contrast: number
  saturation: number
  whitePoint: number
  blackPoint: number
}

export type AdjustmentKey = Exclude<keyof ImageAdjustments, 'enabled'>

export const neutralAdjustments: ImageAdjustments = {
  enabled: false,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  whitePoint: 100,
  blackPoint: 0,
}

export const adjustmentLimits: Record<AdjustmentKey, { min: number; max: number }> = {
  brightness: { min: -50, max: 50 },
  contrast: { min: -50, max: 100 },
  saturation: { min: -100, max: 100 },
  whitePoint: { min: 50, max: 100 },
  blackPoint: { min: 0, max: 50 },
}

export const adjustmentKeys: AdjustmentKey[] = ['whitePoint', 'blackPoint', 'brightness', 'contrast', 'saturation']

export const minimumLevelsGap = 10

const levelsStep = 1

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

const clampUnit = (value: number): number => clamp(value, 0, 1)

export const isNeutralAdjustments = (adjustments: ImageAdjustments): boolean =>
  !adjustments.enabled || adjustmentKeys.every((key) => adjustments[key] === neutralAdjustments[key])

export const areAdjustmentsValid = (adjustments: ImageAdjustments): boolean =>
  adjustmentKeys.every((key) => adjustments[key] >= adjustmentLimits[key].min && adjustments[key] <= adjustmentLimits[key].max) &&
  adjustments.blackPoint < adjustments.whitePoint - minimumLevelsGap

export function withAdjustment(adjustments: ImageAdjustments, key: AdjustmentKey, value: number): ImageAdjustments {
  const limited = clamp(value, adjustmentLimits[key].min, adjustmentLimits[key].max)
  if (key === 'whitePoint') {
    return { ...adjustments, whitePoint: Math.max(limited, adjustments.blackPoint + minimumLevelsGap + levelsStep) }
  }
  if (key === 'blackPoint') {
    return { ...adjustments, blackPoint: Math.min(limited, adjustments.whitePoint - minimumLevelsGap - levelsStep) }
  }
  return { ...adjustments, [key]: limited }
}

const redLuma = 0.2126
const greenLuma = 0.7152
const blueLuma = 0.0722

export function applyAdjustments(targetLinear: Float32Array, adjustments: ImageAdjustments): Float32Array {
  if (isNeutralAdjustments(adjustments)) return targetLinear.slice()
  const result = new Float32Array(targetLinear.length)
  const black = adjustments.blackPoint / 100
  const levelsRange = adjustments.whitePoint / 100 - black
  const brightnessOffset = adjustments.brightness / 100
  const contrastFactor = (100 + adjustments.contrast) / 100
  const saturationFactor = (100 + adjustments.saturation) / 100
  const toneMap = (linear: number): number => {
    const levelled = clampUnit((linearToSrgb(clampUnit(linear)) - black) / levelsRange)
    return (levelled + brightnessOffset - 0.5) * contrastFactor + 0.5
  }
  for (let offset = 0; offset < targetLinear.length; offset += 3) {
    const red = toneMap(targetLinear[offset])
    const green = toneMap(targetLinear[offset + 1])
    const blue = toneMap(targetLinear[offset + 2])
    const luma = redLuma * red + greenLuma * green + blueLuma * blue
    result[offset] = srgbToLinear(clampUnit(luma + (red - luma) * saturationFactor))
    result[offset + 1] = srgbToLinear(clampUnit(luma + (green - luma) * saturationFactor))
    result[offset + 2] = srgbToLinear(clampUnit(luma + (blue - luma) * saturationFactor))
  }
  return result
}
