import { expect, test } from 'vitest'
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
