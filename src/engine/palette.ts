import { hexToLinearRgb, linearRgbToOklab, linearRgbToOklabInto, relativeLuminance } from './color.ts'
import type { Rgb, Thread } from './types.ts'

const PALETTE_RESOLUTION = 64
const MIX_STEPS = 11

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

export function suggestPalette(
  target: Float32Array,
  weights: Float32Array,
  resolution: number,
  library: Thread[],
  background: Rgb,
  count: number,
  locked: string[] = [],
  excluded: string[] = [],
): Thread[] {
  const downscaled = downscale(target, weights, resolution)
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

  while (selected.length < count && candidates.length > 0) {
    let bestIndex = 0
    let bestGain = -Infinity
    let bestDistance = -Infinity
    candidates.forEach((thread, candidateIndex) => {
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
    })
    const [chosen] = candidates.splice(bestIndex, 1)
    selected.push(chosen)
    applyThread(chosen)
  }
  return sortLightToDark(selected)
}
