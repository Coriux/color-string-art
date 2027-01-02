import { expect, test } from 'vitest'
import { linearToSrgb } from '../../src/engine/color.ts'
import { contactPoint, rasterizeSegment, segmentLengthFactor } from '../../src/engine/geometry.ts'
import { LayerStack, threadCoverageFor } from '../../src/engine/layerStack.ts'
import { renderPreview } from '../../src/engine/preview.ts'
import type { FrameConfig, LayerSequence, Rgb } from '../../src/engine/types.ts'

const frame: FrameConfig = {
  pinCount: 288,
  hoopDiameterMm: 630,
  nailDiameterMm: 1.5,
  threadDiameterMm: 0.22,
  minPinGap: 20,
  simResolution: 400,
}
const white: Rgb = [1, 1, 1]
const black: Rgb = [0, 0, 0]

function channelsAt(pixels: Uint8ClampedArray, resolution: number, x: number, y: number) {
  const base = (y * resolution + x) * 4
  return [pixels[base], pixels[base + 1], pixels[base + 2], pixels[base + 3]]
}

test('preview of one black diameter line darkens the center pixel and leaves a corner background', () => {
  const resolution = 200
  const sequence: LayerSequence = {
    start: { pin: 0, direction: 'cw' },
    steps: [{ pin: 144, direction: 'cw' }],
  }
  const pixels = renderPreview([sequence], [black], white, frame, resolution)
  expect(pixels.length).toBe(resolution * resolution * 4)
  const center = channelsAt(pixels, resolution, 100, 100)
  expect(center[0]).toBeLessThan(255)
  expect(center[3]).toBe(255)
  expect(channelsAt(pixels, resolution, 5, 100)).toEqual([255, 255, 255, 255])
  expect(channelsAt(pixels, resolution, 0, 0)).toEqual([238, 238, 238, 255])
})

function mulberry32(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

test('preview at the simulation resolution matches the LayerStack composite within one byte per channel', () => {
  const resolution = 120
  const smallFrame: FrameConfig = { ...frame, pinCount: 60, minPinGap: 5, simResolution: resolution }
  const random = mulberry32(7)
  const layerColors: Rgb[] = [
    [0.9, 0.1, 0.1],
    [0.1, 0.6, 0.9],
    [0, 0, 0],
  ]
  const randomStep = () => ({
    pin: Math.floor(random() * smallFrame.pinCount),
    direction: random() < 0.5 ? ('cw' as const) : ('ccw' as const),
  })
  const sequences: LayerSequence[] = layerColors.map(() => ({
    start: randomStep(),
    steps: Array.from({ length: 40 }, randomStep),
  }))
  const pixelCount = resolution * resolution
  const insideCircle = new Uint8Array(pixelCount)
  const center = (resolution - 1) / 2
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      insideCircle[y * resolution + x] = Math.hypot(x - center, y - center) > resolution / 2 ? 0 : 1
    }
  }
  const stack = new LayerStack(
    resolution,
    layerColors,
    white,
    threadCoverageFor(smallFrame, resolution),
    new Float32Array(pixelCount * 3),
    Float32Array.from(insideCircle),
    'linearRgb',
  )
  const raster = new Int32Array(2 * resolution)
  sequences.forEach((sequence, layer) => {
    let previous = sequence.start
    for (const step of sequence.steps) {
      const [departX, departY] = contactPoint(previous.pin, previous.direction, 'depart', smallFrame, resolution)
      const [arriveX, arriveY] = contactPoint(step.pin, step.direction, 'arrive', smallFrame, resolution)
      const count = rasterizeSegment(departX, departY, arriveX, arriveY, resolution, raster)
      stack.applySegment(layer, raster, count, segmentLengthFactor(departX, departY, arriveX, arriveY))
      previous = step
    }
  })
  const composite = stack.compositeLinear()
  const preview = renderPreview(sequences, layerColors, white, smallFrame, resolution)
  let comparedPixels = 0
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    if (insideCircle[pixel] === 0) continue
    comparedPixels++
    for (let channel = 0; channel < 3; channel++) {
      const expected = Math.round(linearToSrgb(Math.min(1, Math.max(0, composite[pixel * 3 + channel]))) * 255)
      expect(Math.abs(preview[pixel * 4 + channel] - expected)).toBeLessThanOrEqual(1)
    }
  }
  expect(comparedPixels).toBeGreaterThan(pixelCount / 2)
  expect(preview.some((value, index) => index % 4 === 0 && value < 250)).toBe(true)
})

function totalLinearDarkness(pixels: Uint8ClampedArray, resolution: number): number {
  let darkness = 0
  const center = (resolution - 1) / 2
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      if (Math.hypot(x - center, y - center) > resolution / 2) continue
      const base = (y * resolution + x) * 4
      darkness += 1 - ((pixels[base] / 255) ** 2.2 + (pixels[base + 1] / 255) ** 2.2 + (pixels[base + 2] / 255) ** 2.2) / 3
    }
  }
  return darkness
}

function singleChord(fromPin: number, toPin: number): LayerSequence[] {
  return [{ start: { pin: fromPin, direction: 'cw' }, steps: [{ pin: toPin, direction: 'ccw' }] }]
}

test('a 45° chord darkens the preview as much as a horizontal chord of the same length', () => {
  const resolution = 400
  const halfGap = 50
  const horizontal = renderPreview(singleChord(144 - halfGap, 144 + halfGap), [black], white, frame, resolution)
  const diagonal = renderPreview(singleChord(180 - halfGap, 180 + halfGap), [black], white, frame, resolution)
  const ratio = totalLinearDarkness(diagonal, resolution) / totalLinearDarkness(horizontal, resolution)
  expect(ratio).toBeGreaterThan(0.97)
  expect(ratio).toBeLessThan(1.03)
})
