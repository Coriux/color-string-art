import { expect, test } from 'vitest'
import {
  contactPoint,
  pinCenter,
  pinGap,
  rasterizeSegment,
  segmentLengthFactor,
  segmentLengthMm,
} from '../../src/engine/geometry.ts'
import type { FrameConfig } from '../../src/engine/types.ts'

const frame: FrameConfig = {
  pinCount: 288,
  hoopDiameterMm: 630,
  nailDiameterMm: 1.5,
  threadDiameterMm: 0.22,
  minPinGap: 20,
  simResolution: 400,
}

test('pin 0 is top, pin 72 of 288 is right', () => {
  const [x0, y0] = pinCenter(0, frame, 400)
  expect(x0).toBeCloseTo(200, 0)
  expect(y0).toBeLessThan(5)
  const [x72, y72] = pinCenter(72, frame, 400)
  expect(x72).toBeGreaterThan(395)
  expect(y72).toBeCloseTo(200, 0)
})

test('cw wrap at top pin arrives left, departs right', () => {
  expect(contactPoint(0, 'cw', 'arrive', frame, 400)[0]).toBeLessThan(200)
  expect(contactPoint(0, 'cw', 'depart', frame, 400)[0]).toBeGreaterThan(200)
  expect(contactPoint(0, 'ccw', 'arrive', frame, 400)[0]).toBeGreaterThan(200)
  expect(contactPoint(0, 'ccw', 'depart', frame, 400)[0]).toBeLessThan(200)
})

test('rasterized segment has no duplicates and covers both ends', () => {
  const out = new Int32Array(2000)
  const count = rasterizeSegment(0, 0, 399, 399, 400, out)
  const indices = Array.from(out.subarray(0, count))
  expect(count).toBeGreaterThanOrEqual(400)
  expect(count).toBeLessThanOrEqual(565)
  expect(new Set(indices).size).toBe(count)
  expect(indices).toContain(0)
  expect(indices).toContain(399 * 400 + 399)
})

test('rasterized segment clamps coordinates outside the grid', () => {
  const out = new Int32Array(2000)
  const count = rasterizeSegment(-5, 10, 410, 10, 400, out)
  for (let i = 0; i < count; i++) {
    expect(out[i]).toBeGreaterThanOrEqual(0)
    expect(out[i]).toBeLessThan(400 * 400)
  }
})

test('segment length of a diameter is ~630 mm', () => {
  expect(
    segmentLengthMm({ pin: 0, direction: 'cw' }, { pin: 144, direction: 'cw' }, frame),
  ).toBeCloseTo(630, -1)
})

test('pinGap wraps around', () => {
  expect(pinGap(5, 283, 288)).toBe(10)
  expect(pinGap(283, 5, 288)).toBe(10)
  expect(pinGap(0, 144, 288)).toBe(144)
  expect(pinGap(7, 7, 288)).toBe(0)
})

test('segment length factor is the length per rasterized pixel: 1 on the axes, √2 at 45°', () => {
  expect(segmentLengthFactor(0, 0, 10, 0)).toBeCloseTo(1, 9)
  expect(segmentLengthFactor(0, 0, 0, -7)).toBeCloseTo(1, 9)
  expect(segmentLengthFactor(0, 0, 5, 5)).toBeCloseTo(Math.SQRT2, 9)
  expect(segmentLengthFactor(0, 0, 4, 3)).toBeCloseTo(5 / 4, 9)
  expect(segmentLengthFactor(3, 3, 3, 3)).toBe(1)
})
