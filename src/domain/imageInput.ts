import { srgbToLinear } from '../engine/color.ts'

export interface CropSquare {
  left: number
  top: number
  size: number
}

const linearLookup = Float32Array.from({ length: 256 }, (_, byte) => srgbToLinear(byte / 255))

export function flattenOnWhite(rgba: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  const result = new Uint8ClampedArray(rgba.length)
  for (let offset = 0; offset < rgba.length; offset += 4) {
    const alpha = rgba[offset + 3] / 255
    for (let channel = 0; channel < 3; channel++) {
      result[offset + channel] = Math.round(rgba[offset + channel] * alpha + 255 * (1 - alpha))
    }
    result[offset + 3] = 255
  }
  return result
}

export function fitWithin(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const longestSide = Math.max(width, height)
  if (longestSide <= maxSide) return { width, height }
  const scale = maxSide / longestSide
  return {
    width: Math.min(maxSide, Math.max(1, Math.round(width * scale))),
    height: Math.min(maxSide, Math.max(1, Math.round(height * scale))),
  }
}

function overlapRange(start: number, end: number, limit: number): [number, number] {
  const clampedStart = Math.min(Math.max(start, 0), limit)
  const clampedEnd = Math.min(Math.max(end, 0), limit)
  if (clampedEnd - clampedStart > 1e-9) return [clampedStart, clampedEnd]
  const nearest = Math.min(Math.max(Math.floor(start), 0), limit - 1)
  return [nearest, nearest + 1]
}

export function cropToTarget(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  crop: CropSquare,
  resolution: number,
): Float32Array {
  const target = new Float32Array(resolution * resolution * 3)
  const step = crop.size / resolution
  for (let outY = 0; outY < resolution; outY++) {
    const [fromY, toY] = overlapRange(crop.top + outY * step, crop.top + (outY + 1) * step, height)
    for (let outX = 0; outX < resolution; outX++) {
      const [fromX, toX] = overlapRange(crop.left + outX * step, crop.left + (outX + 1) * step, width)
      let red = 0
      let green = 0
      let blue = 0
      let totalWeight = 0
      for (let y = Math.floor(fromY); y < Math.ceil(toY); y++) {
        const weightY = Math.min(y + 1, toY) - Math.max(y, fromY)
        for (let x = Math.floor(fromX); x < Math.ceil(toX); x++) {
          const weight = weightY * (Math.min(x + 1, toX) - Math.max(x, fromX))
          const offset = (y * width + x) * 4
          red += linearLookup[rgba[offset]] * weight
          green += linearLookup[rgba[offset + 1]] * weight
          blue += linearLookup[rgba[offset + 2]] * weight
          totalWeight += weight
        }
      }
      const targetOffset = (outY * resolution + outX) * 3
      target[targetOffset] = red / totalWeight
      target[targetOffset + 1] = green / totalWeight
      target[targetOffset + 2] = blue / totalWeight
    }
  }
  return target
}

function isInsideCircle(x: number, y: number, resolution: number): boolean {
  const center = (resolution - 1) / 2
  return Math.hypot(x - center, y - center) <= resolution / 2
}

export function circleWeights(resolution: number): Float32Array {
  const weights = new Float32Array(resolution * resolution)
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      weights[y * resolution + x] = isInsideCircle(x, y, resolution) ? 1 : 0
    }
  }
  return weights
}

export function applyBrush(
  weights: Float32Array,
  resolution: number,
  cx: number,
  cy: number,
  radius: number,
  value: number,
): void {
  const minY = Math.max(0, Math.floor(cy - radius))
  const maxY = Math.min(resolution - 1, Math.ceil(cy + radius))
  const minX = Math.max(0, Math.floor(cx - radius))
  const maxX = Math.min(resolution - 1, Math.ceil(cx + radius))
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (Math.hypot(x - cx, y - cy) > radius) continue
      if (!isInsideCircle(x, y, resolution)) continue
      weights[y * resolution + x] = value
    }
  }
}

export function weightsToGray(weights: Float32Array): Uint8ClampedArray {
  const gray = new Uint8ClampedArray(weights.length)
  for (let index = 0; index < weights.length; index++) {
    gray[index] = Math.round((weights[index] / 4) * 255)
  }
  return gray
}

export const importantWeight = 4
export const normalWeight = 1
export const unimportantWeight = 0.25
export const excludedWeight = 0

const brushWeightLevels = [excludedWeight, unimportantWeight, normalWeight, importantWeight]

const nearestBrushWeight = (weight: number): number =>
  brushWeightLevels.reduce((best, level) => (Math.abs(level - weight) < Math.abs(best - weight) ? level : best))

export function grayToWeights(gray: Uint8ClampedArray): Float32Array {
  const weights = new Float32Array(gray.length)
  for (let index = 0; index < gray.length; index++) {
    weights[index] = nearestBrushWeight((gray[index] / 255) * importantWeight)
  }
  return weights
}

export function effectiveWeights(weights: Float32Array, focusMode: boolean): Float32Array {
  if (!focusMode) return weights.slice()
  return weights.map((weight) => (weight === normalWeight ? unimportantWeight : weight))
}

export const hasImportantWeight = (weights: Float32Array): boolean => weights.includes(importantWeight)

const subjectCoverageThreshold = 0.5
const subjectSeamShare = 0.015

function dilatedSubjectRegion(coverage: Float32Array, resolution: number): Uint8Array {
  const radius = Math.max(1, Math.round(subjectSeamShare * resolution))
  const offsets: [number, number][] = []
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) if (dx * dx + dy * dy <= radius * radius) offsets.push([dx, dy])
  const region = new Uint8Array(coverage.length)
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      if (coverage[y * resolution + x] < subjectCoverageThreshold) continue
      for (const [dx, dy] of offsets) {
        const sampleX = x + dx
        const sampleY = y + dy
        if (sampleX >= 0 && sampleX < resolution && sampleY >= 0 && sampleY < resolution) region[sampleY * resolution + sampleX] = 1
      }
    }
  }
  return region
}

export function withSubjectImportance(weights: Float32Array, coverage: Float32Array, resolution: number, markImportant: boolean): Float32Array {
  const region = dilatedSubjectRegion(coverage, resolution)
  return weights.map((weight, index) => {
    if (region[index] === 0 || weight === excludedWeight) return weight
    if (markImportant) return importantWeight
    return weight === importantWeight ? normalWeight : weight
  })
}
