import { expect, test } from 'vitest'
import { rasterizeSegment, segmentLengthFactor } from '../../src/engine/geometry.ts'
import { LayerStack, threadCoverageFor } from '../../src/engine/layerStack.ts'
import type { ErrorMetric } from '../../src/engine/layerStack.ts'
import type { Rgb } from '../../src/engine/types.ts'

const resolution = 16
const pixelCount = resolution * resolution
const white: Rgb = [1, 1, 1]
const yellow: Rgb = [1, 0.8, 0]
const black: Rgb = [0, 0, 0]

function mulberry32(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

function circleWeights(): Float32Array {
  const weights = new Float32Array(pixelCount)
  const center = (resolution - 1) / 2
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const inside = Math.hypot(x - center, y - center) <= resolution / 2
      weights[y * resolution + x] = inside ? 1 : 0
    }
  }
  return weights
}

function randomTarget(random: () => number): Float32Array {
  const target = new Float32Array(pixelCount * 3)
  for (let index = 0; index < target.length; index++) target[index] = random()
  return target
}

function makeStack(colors: Rgb[], metric: ErrorMetric, target: Float32Array, coverage = 0.4) {
  return new LayerStack(resolution, colors, white, coverage, target, circleWeights(), metric)
}

function rowSegment(row: number): Int32Array {
  const pixels = new Int32Array(resolution)
  for (let x = 0; x < resolution; x++) pixels[x] = row * resolution + x
  return pixels
}

test('no threads → composite equals background everywhere', () => {
  const stack = makeStack([yellow, black], 'linearRgb', new Float32Array(pixelCount * 3))
  const composite = stack.compositeLinear()
  expect(composite.length).toBe(pixelCount * 3)
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    expect(composite[pixel * 3]).toBeCloseTo(1, 6)
    expect(composite[pixel * 3 + 1]).toBeCloseTo(1, 6)
    expect(composite[pixel * 3 + 2]).toBeCloseTo(1, 6)
  }
})

test('top layer wins: black layer (index 1) over yellow (index 0) on same pixels is darker than yellow over black', () => {
  const target = new Float32Array(pixelCount * 3)
  const segment = rowSegment(8)
  const blackOnTop = makeStack([yellow, black], 'linearRgb', target, 0.7)
  const yellowOnTop = makeStack([black, yellow], 'linearRgb', target, 0.7)
  for (let layer = 0; layer < 2; layer++) {
    blackOnTop.applySegment(layer, segment, resolution, 1)
    yellowOnTop.applySegment(layer, segment, resolution, 1)
  }
  const pixel = 8 * resolution + 8
  const blackOnTopComposite = blackOnTop.compositeLinear()
  const yellowOnTopComposite = yellowOnTop.compositeLinear()
  const brightness = (composite: Float32Array) =>
    composite[pixel * 3] + composite[pixel * 3 + 1] + composite[pixel * 3 + 2]
  expect(brightness(blackOnTopComposite)).toBeLessThan(brightness(yellowOnTopComposite))
})

test.each<ErrorMetric>(['linearRgb', 'oklab'])(
  'gainForSegment equals totalError before minus after (%s)',
  (metric) => {
    const random = mulberry32(12345)
    const stack = makeStack([yellow, [0.8, 0.1, 0.1], black], metric, randomTarget(random))
    const pixels = new Int32Array(2 * resolution)
    for (let round = 0; round < 50; round++) {
      const layer = Math.floor(random() * 3)
      const x0 = Math.floor(random() * resolution)
      const y0 = Math.floor(random() * resolution)
      const x1 = Math.floor(random() * resolution)
      const y1 = Math.floor(random() * resolution)
      const count = rasterizeSegment(x0, y0, x1, y1, resolution, pixels)
      const before = stack.totalError()
      const lengthFactor = segmentLengthFactor(x0, y0, x1, y1)
      const gain = stack.gainForSegment(layer, pixels, count, lengthFactor)
      expect(stack.totalError()).toBe(before)
      stack.applySegment(layer, pixels, count, lengthFactor)
      const expected = before - stack.totalError()
      expect(Math.abs(gain - expected)).toBeLessThan(1e-6 * Math.max(1, Math.abs(expected)))
    }
  },
)

test('meanCoverage is 0 for empty stack and grows monotonically', () => {
  const stack = makeStack([yellow, black], 'linearRgb', new Float32Array(pixelCount * 3))
  expect(stack.meanCoverage()).toBe(0)
  let previous = 0
  for (let row = 0; row < resolution; row++) {
    stack.applySegment(row % 2, rowSegment(row), resolution, 1)
    const coverage = stack.meanCoverage()
    expect(coverage).toBeGreaterThanOrEqual(previous)
    previous = coverage
  }
  expect(previous).toBeGreaterThan(0)
})

test('threadCoverageFor is thread diameter over pixel size, capped at 1', () => {
  const frame = {
    pinCount: 288,
    hoopDiameterMm: 630,
    nailDiameterMm: 1.5,
    threadDiameterMm: 0.22,
    minPinGap: 20,
    simResolution: 400,
  }
  expect(threadCoverageFor(frame, 400)).toBeCloseTo(0.22 / (630 / 400), 9)
  expect(threadCoverageFor(frame, 10000)).toBe(1)
})

function totalDarkness(composite: Float32Array): number {
  let darkness = 0
  for (let index = 0; index < composite.length; index++) darkness += 1 - composite[index]
  return darkness
}

function darknessAfterSegment(x0: number, y0: number, x1: number, y1: number): number {
  const size = 64
  const appThreadCoverage = 0.22 / (630 / 400)
  const stack = new LayerStack(size, [black], white, appThreadCoverage, new Float32Array(size * size * 3), new Float32Array(size * size).fill(1), 'linearRgb')
  const pixels = new Int32Array(2 * size)
  const count = rasterizeSegment(x0, y0, x1, y1, size, pixels)
  stack.applySegment(0, pixels, count, segmentLengthFactor(x0, y0, x1, y1))
  return totalDarkness(stack.compositeLinear())
}

test('a 45° segment darkens the stack as much as a horizontal segment of the same length', () => {
  const length = 40
  const horizontal = darknessAfterSegment(10, 30, 10 + length, 30)
  const diagonal = darknessAfterSegment(10, 10, 10 + length / Math.SQRT2, 10 + length / Math.SQRT2)
  expect(diagonal / horizontal).toBeGreaterThan(0.97)
  expect(diagonal / horizontal).toBeLessThan(1.03)
})

test('on a light saturated orange target an orange thread gains more than a black thread (oklab)', () => {
  const lightOrange: Rgb = [1, 0.55, 0.25]
  const orangeThread: Rgb = [1, 0.3, 0.02]
  const target = new Float32Array(pixelCount * 3)
  for (let pixel = 0; pixel < pixelCount; pixel++) target.set(lightOrange, pixel * 3)
  const stack = makeStack([orangeThread, black], 'oklab', target, 0.14)
  const segment = rowSegment(8)
  const orangeGain = stack.gainForSegment(0, segment, resolution, 1)
  const blackGain = stack.gainForSegment(1, segment, resolution, 1)
  expect(orangeGain).toBeGreaterThan(blackGain)
})
