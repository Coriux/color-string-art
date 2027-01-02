export type PortraitPreset = 'portrait' | 'animal' | 'painting'

export type SmoothingLevel = 'off' | 'light' | 'strong'

export interface PortraitPrepSettings {
  enabled: boolean
  preset: PortraitPreset
  backgroundGray: number
  outlineStrength: number
  localContrast: number
  smoothing: SmoothingLevel
  markSubjectImportant: boolean
}

export type PortraitPresetValues = Omit<PortraitPrepSettings, 'enabled' | 'markSubjectImportant'>

export interface PrepImage {
  size: number
  rgb: Float32Array
  alpha: Float32Array
}

export interface PrepParameters {
  backgroundGray: number
  outlineStrength: number
  largeContrast: number
  detailContrast: number
  bilateralPasses: number
  highlightProtection: number
}

export const portraitPresetIds: PortraitPreset[] = ['portrait', 'animal', 'painting']

export const smoothingLevels: SmoothingLevel[] = ['off', 'light', 'strong']

export const portraitPresets: Record<PortraitPreset, PortraitPresetValues> = {
  portrait: { preset: 'portrait', backgroundGray: 108, outlineStrength: 55, localContrast: 60, smoothing: 'strong' },
  animal: { preset: 'animal', backgroundGray: 108, outlineStrength: 45, localContrast: 45, smoothing: 'light' },
  painting: { preset: 'painting', backgroundGray: 108, outlineStrength: 40, localContrast: 40, smoothing: 'light' },
}

const highlightProtectionByPreset: Record<PortraitPreset, number> = { portrait: 0.5, animal: 0.8, painting: 0.5 }

export const defaultPortraitPrep: PortraitPrepSettings = { ...portraitPresets.portrait, enabled: false, markSubjectImportant: true }

export const portraitPrepLimits = {
  backgroundGray: { min: 0, max: 255 },
  outlineStrength: { min: 0, max: 100 },
  localContrast: { min: 0, max: 100 },
}

export const withPreset = (settings: PortraitPrepSettings, preset: PortraitPreset): PortraitPrepSettings => ({
  ...settings,
  ...portraitPresets[preset],
})

const bilateralPassesBySmoothing: Record<SmoothingLevel, number> = { off: 0, light: 1, strong: 2 }
const detailToLargeContrastRatio = 0.5 / 0.7

export const prepParameters = (settings: PortraitPrepSettings): PrepParameters => ({
  backgroundGray: settings.backgroundGray / 255,
  outlineStrength: settings.outlineStrength / 100,
  largeContrast: settings.localContrast / 100,
  detailContrast: (settings.localContrast / 100) * detailToLargeContrastRatio,
  bilateralPasses: bilateralPassesBySmoothing[settings.smoothing],
  highlightProtection: highlightProtectionByPreset[settings.preset],
})

const bilateralSpatialShare = 0.004
const bilateralRangeSigma = 0.08
const largeContrastSigmaShare = 0.04
const detailContrastSigmaShare = 0.006
const outlineSigmaShare = 0.004
const outlineBandCenter = 0.4
const outlineBandHalfWidth = 0.35
const outlineBandExponent = 1.2
const minimumSubjectAlpha = 0.02
const nearBackgroundShare = 0.012
const farBackgroundShare = 0.06

const clampUnit = (value: number): number => Math.min(1, Math.max(0, value))

function gaussianKernel(sigma: number): Float32Array {
  const radius = Math.max(1, Math.ceil(sigma * 3))
  const kernel = new Float32Array(2 * radius + 1)
  let sum = 0
  for (let offset = -radius; offset <= radius; offset++) {
    const value = Math.exp(-(offset * offset) / (2 * sigma * sigma))
    kernel[offset + radius] = value
    sum += value
  }
  for (let index = 0; index < kernel.length; index++) kernel[index] /= sum
  return kernel
}

function exactGaussianBlur(values: Float32Array, size: number, sigma: number): Float32Array {
  const kernel = gaussianKernel(sigma)
  const radius = (kernel.length - 1) / 2
  const horizontal = new Float32Array(values.length)
  const result = new Float32Array(values.length)
  for (let y = 0; y < size; y++) {
    const row = y * size
    for (let x = 0; x < size; x++) {
      let sum = 0
      for (let offset = -radius; offset <= radius; offset++) sum += kernel[offset + radius] * values[row + Math.min(size - 1, Math.max(0, x + offset))]
      horizontal[row + x] = sum
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0
      for (let offset = -radius; offset <= radius; offset++) sum += kernel[offset + radius] * horizontal[Math.min(size - 1, Math.max(0, y + offset)) * size + x]
      result[y * size + x] = sum
    }
  }
  return result
}

const boxPassCount = 5

function boxRadiiForGaussian(sigma: number): number[] {
  const idealWidth = Math.sqrt((12 * sigma * sigma) / boxPassCount + 1)
  let lowerWidth = Math.floor(idealWidth)
  if (lowerWidth % 2 === 0) lowerWidth--
  const upperWidth = lowerWidth + 2
  const lowerPasses = Math.round((12 * sigma * sigma - boxPassCount * lowerWidth * lowerWidth - 4 * boxPassCount * lowerWidth - 3 * boxPassCount) / (-4 * lowerWidth - 4))
  return Array.from({ length: boxPassCount }, (_, pass) => ((pass < lowerPasses ? lowerWidth : upperWidth) - 1) / 2)
}

const largeSigmaThreshold = 3

function gaussianBlur(values: Float32Array, size: number, sigma: number): Float32Array {
  if (sigma <= largeSigmaThreshold) return exactGaussianBlur(values, size, sigma)
  return boxRadiiForGaussian(sigma).reduce((blurred, radius) => boxBlur(blurred, size, radius), values)
}

function maskedBlur(values: Float32Array, alpha: Float32Array, size: number, sigma: number): Float32Array {
  const blurredValues = gaussianBlur(values.map((value, index) => value * alpha[index]), size, sigma)
  const blurredAlpha = gaussianBlur(alpha, size, sigma)
  return blurredValues.map((value, index) => (blurredAlpha[index] > 1e-4 ? value / blurredAlpha[index] : values[index]))
}

const rangeLookupSize = 4096
const maximumSquaredDifference = 3

function maskedBilateral(rgb: Float32Array, alpha: Float32Array, size: number, spatialSigma: number, rangeSigma: number): Float32Array {
  const radius = Math.ceil(spatialSigma * 2)
  const diameter = 2 * radius + 1
  const spatial = new Float32Array(diameter * diameter)
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) spatial[(dy + radius) * diameter + dx + radius] = Math.exp(-(dx * dx + dy * dy) / (2 * spatialSigma * spatialSigma))
  }
  const rangeFactor = -1 / (2 * rangeSigma * rangeSigma)
  const rangeLookup = Float32Array.from({ length: rangeLookupSize + 1 }, (_, bin) => Math.exp(((bin / rangeLookupSize) * maximumSquaredDifference) * rangeFactor))
  const lookupScale = rangeLookupSize / maximumSquaredDifference
  const result = Float32Array.from(rgb)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const center = y * size + x
      if (alpha[center] < minimumSubjectAlpha) continue
      const red = rgb[center * 3]
      const green = rgb[center * 3 + 1]
      const blue = rgb[center * 3 + 2]
      let sumRed = 0
      let sumGreen = 0
      let sumBlue = 0
      let sumWeight = 0
      for (let dy = -radius; dy <= radius; dy++) {
        const sampleY = y + dy
        if (sampleY < 0 || sampleY >= size) continue
        for (let dx = -radius; dx <= radius; dx++) {
          const sampleX = x + dx
          if (sampleX < 0 || sampleX >= size) continue
          const sample = sampleY * size + sampleX
          const sampleAlpha = alpha[sample]
          if (sampleAlpha < minimumSubjectAlpha) continue
          const differenceRed = rgb[sample * 3] - red
          const differenceGreen = rgb[sample * 3 + 1] - green
          const differenceBlue = rgb[sample * 3 + 2] - blue
          const weight =
            sampleAlpha *
            spatial[(dy + radius) * diameter + dx + radius] *
            rangeLookup[Math.min(rangeLookupSize, Math.round((differenceRed * differenceRed + differenceGreen * differenceGreen + differenceBlue * differenceBlue) * lookupScale))]
          sumRed += rgb[sample * 3] * weight
          sumGreen += rgb[sample * 3 + 1] * weight
          sumBlue += rgb[sample * 3 + 2] * weight
          sumWeight += weight
        }
      }
      result[center * 3] = sumRed / sumWeight
      result[center * 3 + 1] = sumGreen / sumWeight
      result[center * 3 + 2] = sumBlue / sumWeight
    }
  }
  return result
}

function boxBlur(values: Float32Array, size: number, radius: number): Float32Array {
  const horizontal = new Float32Array(values.length)
  const result = new Float32Array(values.length)
  const width = 2 * radius + 1
  for (let y = 0; y < size; y++) {
    const row = y * size
    let sum = 0
    for (let x = -radius; x <= radius; x++) sum += values[row + Math.min(size - 1, Math.max(0, x))]
    for (let x = 0; x < size; x++) {
      horizontal[row + x] = sum / width
      sum += values[row + Math.min(size - 1, x + radius + 1)] - values[row + Math.max(0, x - radius)]
    }
  }
  for (let x = 0; x < size; x++) {
    let sum = 0
    for (let y = -radius; y <= radius; y++) sum += horizontal[Math.min(size - 1, Math.max(0, y)) * size + x]
    for (let y = 0; y < size; y++) {
      result[y * size + x] = sum / width
      sum += horizontal[Math.min(size - 1, y + radius + 1) * size + x] - horizontal[Math.max(0, y - radius) * size + x]
    }
  }
  return result
}

const tripleBoxBlur = (values: Float32Array, size: number, radius: number): Float32Array =>
  boxBlur(boxBlur(boxBlur(values, size, radius), size, radius), size, radius)

function estimateBackground(image: PrepImage, backgroundWeight: Float32Array, radius: number): { weight: Float32Array; channels: Float32Array[] } {
  const pixelCount = image.size * image.size
  const channels = [0, 1, 2].map((channel) => {
    const values = new Float32Array(pixelCount)
    for (let index = 0; index < pixelCount; index++) values[index] = image.rgb[index * 3 + channel] * backgroundWeight[index]
    return tripleBoxBlur(values, image.size, radius)
  })
  return { weight: tripleBoxBlur(backgroundWeight, image.size, radius), channels }
}

export function decontaminateEdges(image: PrepImage): Float32Array {
  const pixelCount = image.size * image.size
  const backgroundWeight = image.alpha.map((alpha) => (alpha < minimumSubjectAlpha ? 1 : 0))
  const near = estimateBackground(image, backgroundWeight, Math.max(1, Math.round(nearBackgroundShare * image.size)))
  const far = estimateBackground(image, backgroundWeight, Math.max(2, Math.round(farBackgroundShare * image.size)))
  const result = Float32Array.from(image.rgb)
  for (let index = 0; index < pixelCount; index++) {
    const alpha = image.alpha[index]
    if (alpha <= minimumSubjectAlpha || alpha >= 1 - minimumSubjectAlpha) continue
    const useNear = near.weight[index] > minimumSubjectAlpha
    const estimate = useNear ? near : far
    const scale = estimate.weight[index]
    if (scale < 1e-4) continue
    for (let channel = 0; channel < 3; channel++) {
      const background = estimate.channels[channel][index] / scale
      result[index * 3 + channel] = clampUnit((image.rgb[index * 3 + channel] - (1 - alpha) * background) / alpha)
    }
  }
  return result
}

const highlightKneeShare = 0.3
const shadowKneeShare = 0.15

function rollOff(value: number, protection: number): number {
  if (protection <= 0) return value
  const highKnee = 1 - highlightKneeShare * protection
  const lowKnee = shadowKneeShare * protection
  if (value > highKnee) return highKnee + (1 - highKnee) * Math.tanh((value - highKnee) / (1 - highKnee))
  if (value < lowKnee) return lowKnee - lowKnee * Math.tanh((lowKnee - value) / lowKnee)
  return value
}

function contrastDelta(rgb: Float32Array, alpha: Float32Array, size: number, parameters: PrepParameters): Float32Array {
  const pixelCount = size * size
  const luma = new Float32Array(pixelCount)
  for (let index = 0; index < pixelCount; index++) luma[index] = 0.299 * rgb[index * 3] + 0.587 * rgb[index * 3 + 1] + 0.114 * rgb[index * 3 + 2]
  let detailed = luma
  if (parameters.largeContrast > 0 || parameters.detailContrast > 0) {
    const largeBlur = maskedBlur(luma, alpha, size, largeContrastSigmaShare * size)
    const contrasted = luma.map((value, index) => value + parameters.largeContrast * (value - largeBlur[index]))
    const smallBlur = maskedBlur(contrasted, alpha, size, detailContrastSigmaShare * size)
    detailed = contrasted.map((value, index) => value + parameters.detailContrast * (value - smallBlur[index]))
  }
  return detailed.map((value, index) => value - luma[index])
}

export function smoothSubject(image: PrepImage, bilateralPasses: number): PrepImage {
  let rgb = image.rgb
  for (let pass = 0; pass < bilateralPasses; pass++) rgb = maskedBilateral(rgb, image.alpha, image.size, bilateralSpatialShare * image.size, bilateralRangeSigma)
  return { ...image, rgb }
}

export const stylizeSubject = (image: PrepImage, parameters: PrepParameters): Uint8ClampedArray<ArrayBuffer> =>
  composeSubject(smoothSubject(image, parameters.bilateralPasses), parameters)

export function composeSubject(image: PrepImage, parameters: PrepParameters): Uint8ClampedArray<ArrayBuffer> {
  const { size, alpha, rgb } = image
  const pixelCount = size * size
  const delta = contrastDelta(rgb, alpha, size, parameters)
  const blurredAlpha = gaussianBlur(alpha, size, outlineSigmaShare * size)
  const result = new Uint8ClampedArray(pixelCount * 4)
  for (let index = 0; index < pixelCount; index++) {
    const band = Math.max(0, 1 - Math.abs(blurredAlpha[index] - outlineBandCenter) / outlineBandHalfWidth)
    const darken = 1 - parameters.outlineStrength * Math.pow(band, outlineBandExponent)
    for (let channel = 0; channel < 3; channel++) {
      const subject = clampUnit(rollOff(rgb[index * 3 + channel] + delta[index], parameters.highlightProtection))
      const composite = alpha[index] * subject + (1 - alpha[index]) * parameters.backgroundGray
      result[index * 4 + channel] = Math.round(clampUnit(composite * darken) * 255)
    }
    result[index * 4 + 3] = 255
  }
  return result
}

export const smoothedForPrep = (image: PrepImage, settings: PortraitPrepSettings): PrepImage =>
  smoothSubject({ ...image, rgb: decontaminateEdges(image) }, prepParameters(settings).bilateralPasses)

export const portraitPrep = (image: PrepImage, settings: PortraitPrepSettings): Uint8ClampedArray<ArrayBuffer> =>
  composeSubject(smoothedForPrep(image, settings), prepParameters(settings))
