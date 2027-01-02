import { expect, test } from 'vitest'
import {
  contactPoint,
  openHookDirection,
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

const pointAt = (pin: number, config: FrameConfig, role: 'arrive' | 'depart', direction: 'cw' | 'ccw') =>
  contactPoint(pin, direction, role, config, config.simResolution)

const sideOfLine = ([ax, ay]: number[], [bx, by]: number[], [px, py]: number[]) => (bx - ax) * (py - ay) - (by - ay) * (px - ax)

const segmentsCross = (a: number[], b: number[], c: number[], d: number[]) =>
  sideOfLine(a, b, c) * sideOfLine(a, b, d) < 0 && sideOfLine(c, d, a) * sideOfLine(c, d, b) < 0

test('open hook direction for hand-worked turns on a clock face', () => {
  const clock = 12
  expect(openHookDirection(3, 0, 9, clock)).toBe('ccw')
  expect(openHookDirection(9, 0, 3, clock)).toBe('cw')
  expect(openHookDirection(0, 6, 3, clock)).toBe('ccw')
  expect(openHookDirection(0, 6, 9, clock)).toBe('cw')
  expect(openHookDirection(10, 2, 11, clock)).toBe('ccw')
  expect(openHookDirection(10, 2, 7, clock)).toBe('cw')
  expect(openHookDirection(4, 10, 4, clock)).toBe('cw')
})

test.each([288, 290, 73])('open hook turns with the thread and keeps both threads apart at the nail (%i pins)', (pinCount) => {
  const config: FrameConfig = { ...frame, pinCount, nailDiameterMm: 2 }
  const middle = 5
  let turnMismatches = 0
  let crossings = 0
  let crossingsWithOppositeWrap = 0
  let checked = 0
  for (let previous = 0; previous < pinCount; previous++) {
    for (let next = 0; next < pinCount; next++) {
      if (previous === next || pinGap(previous, middle, pinCount) < 8 || pinGap(next, middle, pinCount) < 8) continue
      const direction = openHookDirection(previous, middle, next, pinCount)
      const turn = sideOfLine(pinCenter(previous, config, 400), pinCenter(middle, config, 400), pinCenter(next, config, 400))
      if (direction !== (turn > 0 ? 'cw' : 'ccw')) turnMismatches++
      const crossesWith = (wrap: 'cw' | 'ccw') =>
        segmentsCross(
          pinCenter(previous, config, 400),
          pointAt(middle, config, 'arrive', wrap),
          pointAt(middle, config, 'depart', wrap),
          pinCenter(next, config, 400),
        )
      if (crossesWith(direction)) crossings++
      if (crossesWith(direction === 'cw' ? 'ccw' : 'cw')) crossingsWithOppositeWrap++
      checked++
    }
  }
  expect(turnMismatches).toBe(0)
  expect(crossings).toBe(0)
  expect(crossingsWithOppositeWrap).toBe(checked)
})
