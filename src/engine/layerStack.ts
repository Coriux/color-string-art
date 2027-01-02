import { linearRgbToOklabInto } from './color.ts'
import { countThreadsPerLayer } from './geometry.ts'
import type { ErrorMetric, FrameConfig, LayerSequence, Rgb } from './types.ts'

export type { ErrorMetric }

export const defaultChromaWeight = 5
export const vividChromaWeight = 15

export function threadCoverageFor(frame: FrameConfig, resolution: number): number {
  const pixelSizeMm = frame.hoopDiameterMm / resolution
  return Math.min(1, frame.threadDiameterMm / pixelSizeMm)
}

export function coverageForCount(threadCoverage: number, count: number): number {
  return 1 - Math.pow(1 - threadCoverage, count)
}

export function meanCoverageOf(sequences: LayerSequence[], frame: FrameConfig, weights: Float32Array): number {
  const resolution = frame.simResolution
  const threadCoverage = threadCoverageFor(frame, resolution)
  const countsPerLayer = countThreadsPerLayer(sequences, frame, resolution)
  const pixelCount = resolution * resolution
  let sum = 0
  let weighted = 0
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    if (weights[pixel] <= 0) continue
    let transparency = 1
    for (const counts of countsPerLayer) {
      transparency *= 1 - coverageForCount(threadCoverage, counts[pixel])
    }
    sum += 1 - transparency
    weighted++
  }
  return weighted === 0 ? 0 : sum / weighted
}

export class LayerStack {
  private readonly pixelCount: number
  private readonly layerCount: number
  private readonly colorChannels: Float32Array
  private readonly threadKeep: number
  private readonly keeps: Float64Array
  private readonly composite: Float32Array
  private readonly pixelError: Float64Array
  private readonly targetComparable: Float32Array
  private readonly backgroundRgb: Rgb
  private readonly weights: Float32Array
  private readonly metric: ErrorMetric
  private readonly chromaScale: number
  private readonly scratch = new Float64Array(3)
  private readonly labScratch = new Float64Array(3)

  constructor(
    resolution: number,
    layerColors: Rgb[],
    background: Rgb,
    threadCoverage: number,
    target: Float32Array,
    weights: Float32Array,
    metric: ErrorMetric,
    chromaWeight: number = defaultChromaWeight,
  ) {
    this.pixelCount = resolution * resolution
    this.layerCount = layerColors.length
    this.threadKeep = 1 - threadCoverage
    this.weights = weights
    this.metric = metric
    this.chromaScale = Math.sqrt(chromaWeight)
    this.backgroundRgb = background
    this.colorChannels = new Float32Array(this.layerCount * 3)
    layerColors.forEach((color, layer) => {
      this.colorChannels.set(color, layer * 3)
    })
    this.keeps = new Float64Array(this.pixelCount * this.layerCount).fill(1)
    this.composite = new Float32Array(this.pixelCount * 3)
    this.pixelError = new Float64Array(this.pixelCount)
    this.targetComparable = new Float32Array(this.pixelCount * 3)
    for (let pixel = 0; pixel < this.pixelCount; pixel++) {
      const base = pixel * 3
      if (metric === 'oklab') {
        linearRgbToOklabInto(this.labScratch, target[base], target[base + 1], target[base + 2])
        this.targetComparable[base] = this.labScratch[0]
        this.targetComparable[base + 1] = this.labScratch[1] * this.chromaScale
        this.targetComparable[base + 2] = this.labScratch[2] * this.chromaScale
      } else {
        this.targetComparable[base] = target[base]
        this.targetComparable[base + 1] = target[base + 1]
        this.targetComparable[base + 2] = target[base + 2]
      }
      this.composite[base] = background[0]
      this.composite[base + 1] = background[1]
      this.composite[base + 2] = background[2]
      this.pixelError[pixel] = this.errorOf(pixel, background[0], background[1], background[2])
    }
  }

  gainForSegment(layer: number, pixels: Int32Array, count: number, lengthFactor: number): number {
    const segmentKeep = this.keepFor(lengthFactor)
    let gain = 0
    for (let index = 0; index < count; index++) {
      const pixel = pixels[index]
      if (this.weights[pixel] <= 0) continue
      this.foldPixel(pixel, layer, segmentKeep)
      const newError = this.errorOf(pixel, this.scratch[0], this.scratch[1], this.scratch[2])
      gain += this.pixelError[pixel] - newError
    }
    return gain
  }

  applySegment(layer: number, pixels: Int32Array, count: number, lengthFactor: number): void {
    const segmentKeep = this.keepFor(lengthFactor)
    for (let index = 0; index < count; index++) {
      const pixel = pixels[index]
      this.foldPixel(pixel, layer, segmentKeep)
      this.keeps[pixel * this.layerCount + layer] *= segmentKeep
      const base = pixel * 3
      this.composite[base] = this.scratch[0]
      this.composite[base + 1] = this.scratch[1]
      this.composite[base + 2] = this.scratch[2]
      this.pixelError[pixel] = this.errorOf(
        pixel,
        this.scratch[0],
        this.scratch[1],
        this.scratch[2],
      )
    }
  }

  compositeLinear(): Float32Array {
    return this.composite.slice()
  }

  totalError(): number {
    let total = 0
    for (let pixel = 0; pixel < this.pixelCount; pixel++) total += this.pixelError[pixel]
    return total
  }

  meanCoverage(): number {
    let sum = 0
    let weighted = 0
    for (let pixel = 0; pixel < this.pixelCount; pixel++) {
      if (this.weights[pixel] <= 0) continue
      let transparency = 1
      const base = pixel * this.layerCount
      for (let layer = 0; layer < this.layerCount; layer++) {
        transparency *= this.keeps[base + layer]
      }
      sum += 1 - transparency
      weighted++
    }
    return weighted === 0 ? 0 : sum / weighted
  }

  private keepFor(lengthFactor: number): number {
    return Math.pow(this.threadKeep, lengthFactor)
  }

  private foldPixel(pixel: number, extraLayer: number, extraKeep: number): void {
    let red = this.backgroundRgb[0]
    let green = this.backgroundRgb[1]
    let blue = this.backgroundRgb[2]
    const base = pixel * this.layerCount
    for (let layer = 0; layer < this.layerCount; layer++) {
      const keep = this.keeps[base + layer] * (layer === extraLayer ? extraKeep : 1)
      if (keep === 1) continue
      const coverage = 1 - keep
      const colorBase = layer * 3
      red = red * keep + this.colorChannels[colorBase] * coverage
      green = green * keep + this.colorChannels[colorBase + 1] * coverage
      blue = blue * keep + this.colorChannels[colorBase + 2] * coverage
    }
    this.scratch[0] = red
    this.scratch[1] = green
    this.scratch[2] = blue
  }

  private errorOf(pixel: number, red: number, green: number, blue: number): number {
    const weight = this.weights[pixel]
    if (weight <= 0) return 0
    const base = pixel * 3
    let first = red
    let second = green
    let third = blue
    if (this.metric === 'oklab') {
      linearRgbToOklabInto(this.labScratch, red, green, blue)
      first = this.labScratch[0]
      second = this.labScratch[1] * this.chromaScale
      third = this.labScratch[2] * this.chromaScale
    }
    const d0 = first - this.targetComparable[base]
    const d1 = second - this.targetComparable[base + 1]
    const d2 = third - this.targetComparable[base + 2]
    return weight * (d0 * d0 + d1 * d1 + d2 * d2)
  }
}
