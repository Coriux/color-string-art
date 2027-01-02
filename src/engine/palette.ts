import { hexToLinearRgb, linearRgbToOklab, linearRgbToOklabInto, relativeLuminance } from './color.ts'
import { vividChromaWeight } from './layerStack.ts'
import type { Rgb, Thread } from './types.ts'

const PALETTE_RESOLUTION = 64
const MIX_STEPS = 11
const CHROMATIC_MINIMUM_CHROMA = 0.08
const DARK_NEUTRAL_MAXIMUM_LIGHTNESS = 0.5
const DARK_NEUTRAL_MAXIMUM_CHROMA = 0.03
const SIMILAR_HUE_DEGREES = 30
const DARK_THREAD_MAXIMUM_LIGHTNESS = 0.43
const FITTING_HUE_DEGREES = 30
const FITTING_HUE_MINIMUM_SHARE = 0.05
const COLORED_PIXEL_MINIMUM_CHROMA = 0.04
const NEUTRAL_IMAGE_MAXIMUM_COLORED_SHARE = 0.03
const NEUTRAL_THREAD_MAXIMUM_CHROMA = 0.03
const WARM_NEUTRAL_MINIMUM_HUE_DEGREES = 30
const WARM_NEUTRAL_MAXIMUM_HUE_DEGREES = 110

export interface PaletteOptions {
  vivid?: boolean
  saturation?: number
}

interface ThreadCharacter {
  lightness: number
  isChromatic: boolean
  isDarkNeutral: boolean
  suitsNeutralImage: boolean
  hueDegrees: number
}

function threadCharacter(thread: Thread): ThreadCharacter {
  const [lightness, green, blue] = linearRgbToOklab(hexToLinearRgb(thread.hex))
  const chroma = Math.hypot(green, blue)
  const isChromatic = chroma >= CHROMATIC_MINIMUM_CHROMA
  const hueDegrees = (Math.atan2(blue, green) * 180) / Math.PI
  const isWarmNeutral =
    !isChromatic && hueDegrees >= WARM_NEUTRAL_MINIMUM_HUE_DEGREES && hueDegrees <= WARM_NEUTRAL_MAXIMUM_HUE_DEGREES
  return {
    lightness,
    isChromatic,
    isDarkNeutral: chroma < DARK_NEUTRAL_MAXIMUM_CHROMA && lightness < DARK_NEUTRAL_MAXIMUM_LIGHTNESS,
    suitsNeutralImage: chroma < NEUTRAL_THREAD_MAXIMUM_CHROMA || isWarmNeutral,
    hueDegrees,
  }
}

function isNeutralImage(downscaled: DownscaledTarget, coloredPixelMinimumChroma: number): boolean {
  let totalWeight = 0
  let coloredWeight = 0
  for (let index = 0; index < downscaled.pixelCount; index++) {
    const weight = downscaled.weights[index]
    const chroma = Math.hypot(downscaled.lab[index * 3 + 1], downscaled.lab[index * 3 + 2])
    totalWeight += weight
    if (chroma >= coloredPixelMinimumChroma) coloredWeight += weight
  }
  return totalWeight === 0 || coloredWeight / totalWeight < NEUTRAL_IMAGE_MAXIMUM_COLORED_SHARE
}

function hueDifferenceDegrees(first: number, second: number): number {
  const difference = Math.abs(first - second) % 360
  return difference > 180 ? 360 - difference : difference
}

export function sortLightToDark(threads: Thread[]): Thread[] {
  return threads
    .map((thread) => ({ thread, luminance: relativeLuminance(hexToLinearRgb(thread.hex)) }))
    .sort((left, right) => right.luminance - left.luminance)
    .map((entry) => entry.thread)
}

interface DownscaledTarget {
  lab: Float64Array
  weights: Float32Array
  pixelCount: number
}

function downscale(
  target: Float32Array,
  weights: Float32Array,
  resolution: number,
): DownscaledTarget {
  const size = Math.min(PALETTE_RESOLUTION, resolution)
  const pixelCount = size * size
  const averagedColor = new Float64Array(pixelCount * 3)
  const averagedWeights = new Float32Array(pixelCount)
  const counts = new Float64Array(pixelCount)
  for (let y = 0; y < resolution; y++) {
    const targetRow = Math.min(size - 1, Math.floor((y * size) / resolution))
    for (let x = 0; x < resolution; x++) {
      const targetIndex = targetRow * size + Math.min(size - 1, Math.floor((x * size) / resolution))
      const source = y * resolution + x
      const weight = weights[source]
      counts[targetIndex] += 1
      averagedWeights[targetIndex] += weight
      for (let channel = 0; channel < 3; channel++) {
        averagedColor[targetIndex * 3 + channel] += target[source * 3 + channel] * weight
      }
    }
  }
  const lab = new Float64Array(pixelCount * 3)
  for (let index = 0; index < pixelCount; index++) {
    const weightSum = averagedWeights[index]
    if (weightSum > 0) {
      linearRgbToOklabInto(
        lab.subarray(index * 3, index * 3 + 3),
        averagedColor[index * 3] / weightSum,
        averagedColor[index * 3 + 1] / weightSum,
        averagedColor[index * 3 + 2] / weightSum,
      )
    }
    averagedWeights[index] = weightSum / counts[index]
  }
  return { lab, weights: averagedWeights, pixelCount }
}

function labDistance(first: ArrayLike<number>, firstOffset: number, second: ArrayLike<number>): number {
  const lightness = first[firstOffset] - second[0]
  const green = first[firstOffset + 1] - second[1]
  const blue = first[firstOffset + 2] - second[2]
  return Math.sqrt(lightness * lightness + green * green + blue * blue)
}

function pixelErrors(
  downscaled: DownscaledTarget,
  background: Rgb,
  thread: Thread,
): Float64Array {
  const threadColor = hexToLinearRgb(thread.hex)
  const mixes: Float64Array[] = []
  for (let step = 0; step < MIX_STEPS; step++) {
    const coverage = step / (MIX_STEPS - 1)
    const mix = new Float64Array(3)
    linearRgbToOklabInto(
      mix,
      background[0] * (1 - coverage) + threadColor[0] * coverage,
      background[1] * (1 - coverage) + threadColor[1] * coverage,
      background[2] * (1 - coverage) + threadColor[2] * coverage,
    )
    mixes.push(mix)
  }
  const errors = new Float64Array(downscaled.pixelCount)
  for (let index = 0; index < downscaled.pixelCount; index++) {
    let best = Infinity
    for (const mix of mixes) {
      best = Math.min(best, labDistance(downscaled.lab, index * 3, mix))
    }
    errors[index] = best
  }
  return errors
}

const saturationFactor = (saturation = 0): number => 1 + Math.max(0, saturation) / 100

function fittingHueChecker(downscaled: DownscaledTarget, coloredPixelMinimumChroma: number): (hueDegrees: number) => boolean {
  const colorAmountByDegree = new Float64Array(360)
  let totalColorAmount = 0
  for (let index = 0; index < downscaled.pixelCount; index++) {
    const green = downscaled.lab[index * 3 + 1]
    const blue = downscaled.lab[index * 3 + 2]
    const chroma = Math.hypot(green, blue)
    if (chroma < coloredPixelMinimumChroma) continue
    const colorAmount = downscaled.weights[index] * chroma
    const degree = Math.floor((Math.atan2(blue, green) * 180) / Math.PI + 360) % 360
    colorAmountByDegree[degree] += colorAmount
    totalColorAmount += colorAmount
  }
  return (hueDegrees) => {
    let fittingAmount = 0
    colorAmountByDegree.forEach((colorAmount, degree) => {
      if (hueDifferenceDegrees(degree + 0.5, hueDegrees) <= FITTING_HUE_DEGREES) fittingAmount += colorAmount
    })
    return fittingAmount >= totalColorAmount * FITTING_HUE_MINIMUM_SHARE
  }
}

function errorsWithDarkThread(
  downscaled: DownscaledTarget,
  background: Rgb,
  thread: Thread | undefined,
  darkThread: Thread | undefined,
): Float64Array {
  const threadColor = thread === undefined ? background : hexToLinearRgb(thread.hex)
  const darkColor = darkThread === undefined ? background : hexToLinearRgb(darkThread.hex)
  const threadSteps = thread === undefined ? 1 : MIX_STEPS
  const darkSteps = darkThread === undefined ? 1 : MIX_STEPS
  const mixes: Float64Array[] = []
  for (let threadStep = 0; threadStep < threadSteps; threadStep++) {
    const threadCoverage = threadStep / (MIX_STEPS - 1)
    for (let darkStep = 0; darkStep < darkSteps; darkStep++) {
      const darkCoverage = darkStep / (MIX_STEPS - 1)
      const channel = (index: number) =>
        (background[index] * (1 - threadCoverage) + threadColor[index] * threadCoverage) * (1 - darkCoverage) + darkColor[index] * darkCoverage
      const mix = new Float64Array(3)
      linearRgbToOklabInto(mix, channel(0), channel(1), channel(2))
      mixes.push(mix)
    }
  }
  const errors = new Float64Array(downscaled.pixelCount)
  for (let index = 0; index < downscaled.pixelCount; index++) {
    const base = index * 3
    let best = Infinity
    for (const mix of mixes) {
      const lightness = downscaled.lab[base] - mix[0]
      const green = downscaled.lab[base + 1] - mix[1]
      const blue = downscaled.lab[base + 2] - mix[2]
      best = Math.min(best, lightness * lightness + vividChromaWeight * (green * green + blue * blue))
    }
    errors[index] = best
  }
  return errors
}

function suggestVividPalette(
  downscaled: DownscaledTarget,
  coloredPixelMinimumChroma: number,
  library: Thread[],
  background: Rgb,
  count: number,
  locked: string[],
  excluded: string[],
): Thread[] {
  const selected = library.filter((thread) => locked.includes(thread.id))
  if (selected.length >= count) return sortLightToDark(selected)

  const isFittingHue = fittingHueChecker(downscaled, coloredPixelMinimumChroma)
  const describe = (thread: Thread) => {
    const character = threadCharacter(thread)
    return {
      thread,
      ...character,
      isDark: character.lightness < DARK_THREAD_MAXIMUM_LIGHTNESS,
      fits: character.isChromatic && isFittingHue(character.hueDegrees),
    }
  }
  type Candidate = ReturnType<typeof describe>
  let candidates = library.filter((thread) => !locked.includes(thread.id) && !excluded.includes(thread.id)).map(describe)
  const chosen = selected.map(describe)
  const choose = (candidate: Candidate) => {
    chosen.push(candidate)
    candidates = candidates.filter((entry) => entry !== candidate)
  }

  if (!chosen.some((entry) => entry.isDark)) {
    const darkestFirst = candidates.toSorted((left, right) => left.lightness - right.lightness)
    const darkCandidate =
      darkestFirst.find((entry) => entry.isDarkNeutral && entry.isDark) ?? darkestFirst.find((entry) => entry.isDark && entry.fits)
    if (darkCandidate !== undefined) choose(darkCandidate)
  }
  const darkThread = chosen.find((entry) => entry.isDark)?.thread

  const current = errorsWithDarkThread(downscaled, background, undefined, darkThread)
  const errorsById = new Map<string, Float64Array>()
  const errorsOf = (thread: Thread): Float64Array => {
    const known = errorsById.get(thread.id)
    if (known !== undefined) return known
    const errors = errorsWithDarkThread(downscaled, background, thread, darkThread)
    errorsById.set(thread.id, errors)
    return errors
  }
  const applyThread = (thread: Thread) => errorsOf(thread).forEach((error, index) => (current[index] = Math.min(current[index], error)))
  chosen.filter((entry) => entry.thread !== darkThread).forEach((entry) => applyThread(entry.thread))

  const gainOf = ({ thread }: Candidate): number =>
    errorsOf(thread).reduce((gain, error, index) => gain + downscaled.weights[index] * Math.max(0, current[index] - error), 0)
  const hasDistinctHue = (candidate: Candidate): boolean =>
    chosen.every((entry) => !entry.isChromatic || hueDifferenceDegrees(entry.hueDegrees, candidate.hueDegrees) > SIMILAR_HUE_DEGREES)
  const isClearFittingColor = (candidate: Candidate): boolean => candidate.fits && !candidate.isDark
  const preferences: ((candidate: Candidate) => boolean)[] = [
    (candidate) => isClearFittingColor(candidate) && hasDistinctHue(candidate),
    isClearFittingColor,
    (candidate) => candidate.fits,
    (candidate) => candidate.suitsNeutralImage && !candidate.isDark,
    () => true,
  ]
  const backgroundLab = linearRgbToOklab(background)
  const backgroundDistance = ({ thread }: Candidate) => labDistance(linearRgbToOklab(hexToLinearRgb(thread.hex)), 0, backgroundLab)

  while (chosen.length < count && candidates.length > 0) {
    const pool = preferences.map((isPreferred) => candidates.filter(isPreferred)).find((entries) => entries.length > 0) ?? candidates
    const [best] = pool
      .map((candidate) => ({ candidate, gain: gainOf(candidate), distance: backgroundDistance(candidate) }))
      .toSorted((left, right) => right.gain - left.gain || right.distance - left.distance)
    choose(best.candidate)
    applyThread(best.candidate.thread)
  }
  return sortLightToDark(chosen.map((entry) => entry.thread))
}

export function suggestPalette(
  target: Float32Array,
  weights: Float32Array,
  resolution: number,
  library: Thread[],
  background: Rgb,
  count: number,
  locked: string[] = [],
  excluded: string[] = [],
  options: PaletteOptions = {},
): Thread[] {
  const downscaled = downscale(target, weights, resolution)
  const isVivid = options.vivid === true
  const coloredPixelMinimumChroma = COLORED_PIXEL_MINIMUM_CHROMA * (isVivid ? saturationFactor(options.saturation) : 1)
  const neutralImage = isNeutralImage(downscaled, coloredPixelMinimumChroma)
  if (isVivid && !neutralImage) {
    return suggestVividPalette(downscaled, coloredPixelMinimumChroma, library, background, count, locked, excluded)
  }
  const backgroundLab = linearRgbToOklab(background)
  const current = new Float64Array(downscaled.pixelCount)
  for (let index = 0; index < downscaled.pixelCount; index++) {
    current[index] = labDistance(downscaled.lab, index * 3, backgroundLab)
  }

  const selected: Thread[] = library.filter((thread) => locked.includes(thread.id))
  const errorsById = new Map<string, Float64Array>()
  const errorsOf = (thread: Thread) => {
    let errors = errorsById.get(thread.id)
    if (!errors) {
      errors = pixelErrors(downscaled, background, thread)
      errorsById.set(thread.id, errors)
    }
    return errors
  }
  const applyThread = (thread: Thread) => {
    const errors = errorsOf(thread)
    for (let index = 0; index < current.length; index++) {
      current[index] = Math.min(current[index], errors[index])
    }
  }
  selected.forEach(applyThread)
  if (selected.length >= count) return sortLightToDark(selected)

  const candidates = library.filter(
    (thread) => !locked.includes(thread.id) && !excluded.includes(thread.id),
  )
  const backgroundDistance = (thread: Thread) =>
    labDistance(linearRgbToOklab(hexToLinearRgb(thread.hex)), 0, backgroundLab)

  const isEligible = (thread: Thread): boolean => !neutralImage || threadCharacter(thread).suitsNeutralImage

  while (selected.length < count && candidates.length > 0) {
    const eligibleIndices = candidates.flatMap((thread, candidateIndex) => (isEligible(thread) ? [candidateIndex] : []))
    const pool = eligibleIndices.length > 0 ? eligibleIndices : candidates.map((_, candidateIndex) => candidateIndex)
    let bestIndex = pool[0]
    let bestGain = -Infinity
    let bestDistance = -Infinity
    for (const candidateIndex of pool) {
      const thread = candidates[candidateIndex]
      const errors = errorsOf(thread)
      let gain = 0
      for (let index = 0; index < current.length; index++) {
        gain += downscaled.weights[index] * Math.max(0, current[index] - errors[index])
      }
      const distance = backgroundDistance(thread)
      const clearlyBetter = gain > bestGain + 1e-9
      const tied = Math.abs(gain - bestGain) <= 1e-9
      if (clearlyBetter || (tied && distance > bestDistance)) {
        bestIndex = candidateIndex
        bestGain = gain
        bestDistance = distance
      }
    }
    const [chosen] = candidates.splice(bestIndex, 1)
    selected.push(chosen)
    applyThread(chosen)
  }
  return sortLightToDark(selected)
}
