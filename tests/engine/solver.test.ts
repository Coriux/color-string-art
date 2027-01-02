import { expect, test } from 'vitest'
import { contactPoint, pinGap, rasterizeSegment } from '../../src/engine/geometry.ts'
import { meanCoverageOf } from '../../src/engine/layerStack.ts'
import { solve } from '../../src/engine/solver.ts'
import type { SolveInput, SolveProgress } from '../../src/engine/solver.ts'
import type { FrameConfig, LayerSequence, Rgb } from '../../src/engine/types.ts'

const resolution = 120
const frame: FrameConfig = {
  pinCount: 72,
  hoopDiameterMm: 630,
  nailDiameterMm: 1.5,
  threadDiameterMm: 0.22,
  minPinGap: 8,
  simResolution: resolution,
}
const white: Rgb = [1, 1, 1]
const black: Rgb = [0, 0, 0]

function uniformWeights(): Float32Array {
  const weights = new Float32Array(resolution * resolution)
  const center = (resolution - 1) / 2
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      if (Math.hypot(x - center, y - center) <= resolution / 2) weights[y * resolution + x] = 1
    }
  }
  return weights
}

function targetWith(colorAt: (x: number, y: number) => number): Float32Array {
  const target = new Float32Array(resolution * resolution * 3)
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const value = colorAt(x, y)
      target.fill(value, (y * resolution + x) * 3, (y * resolution + x) * 3 + 3)
    }
  }
  return target
}

function darkHalfTarget(): Float32Array {
  return targetWith((x) => (x < resolution / 2 ? 0.1 : 1))
}

function baseInput(overrides: Partial<SolveInput> = {}): SolveInput {
  return {
    frame,
    layerColors: [black],
    background: white,
    target: darkHalfTarget(),
    weights: uniformWeights(),
    metric: 'linearRgb',
    totalBudgetMeters: 40,
    ...overrides,
  }
}

test('white target yields no lines', () => {
  const result = solve(
    baseInput({ target: targetWith(() => 1), layerColors: [black, [0.8, 0, 0]] }),
  )
  expect(result.linesPerLayer).toEqual([0, 0])
  expect(result.stoppedBecause).toBe('noGain')
})

test('dark half target puts most thread length into the dark half', () => {
  const result = solve(baseInput())
  const raster = new Int32Array(2 * resolution)
  let darkPixels = 0
  let totalPixels = 0
  const { start, steps } = result.sequences[0]
  let current = start
  for (const next of steps) {
    const [fromX, fromY] = contactPoint(current.pin, current.direction, 'depart', frame, resolution)
    const [toX, toY] = contactPoint(next.pin, next.direction, 'arrive', frame, resolution)
    const count = rasterizeSegment(fromX, fromY, toX, toY, resolution, raster)
    for (let index = 0; index < count; index++) {
      totalPixels++
      if (raster[index] % resolution < resolution / 2) darkPixels++
    }
    current = next
  }
  expect(steps.length).toBeGreaterThan(20)
  expect(darkPixels / totalPixels).toBeGreaterThan(0.7)
})

function assertWindable(sequence: LayerSequence): void {
  const pins = [sequence.start.pin, ...sequence.steps.map((step) => step.pin)]
  for (let index = 1; index < pins.length; index++) {
    expect(pinGap(pins[index - 1], pins[index], frame.pinCount)).toBeGreaterThanOrEqual(
      frame.minPinGap,
    )
    if (index >= 2) expect(pins[index]).not.toBe(pins[index - 2])
  }
}

test('every step is windable', () => {
  const result = solve(baseInput({ layerColors: [black, [0.8, 0, 0]], totalBudgetMeters: 60 }))
  expect(result.linesPerLayer[0]).toBeGreaterThan(10)
  result.sequences.forEach(assertWindable)
})

test('layer budget caps that layer and others continue', () => {
  const result = solve(
    baseInput({
      layerColors: [black, [0.3, 0.3, 0.3]],
      totalBudgetMeters: 60,
      layerBudgetMeters: [5, undefined],
    }),
  )
  expect(result.metersPerLayer[0]).toBeLessThanOrEqual(5)
  expect(result.metersPerLayer[0]).toBeGreaterThan(3)
  expect(result.metersPerLayer[1]).toBeGreaterThan(5)
})

test('total budget stops with budget', () => {
  const result = solve(baseInput({ totalBudgetMeters: 10 }))
  expect(result.stoppedBecause).toBe('budget')
  const total = result.metersPerLayer.reduce((sum, meters) => sum + meters, 0)
  expect(total).toBeLessThanOrEqual(10)
  expect(total).toBeGreaterThan(8)
})

test('cancel returns partial result with cancelled', () => {
  let checks = 0
  const result = solve(baseInput(), undefined, () => ++checks > 10)
  expect(result.stoppedBecause).toBe('cancelled')
  expect(result.linesPerLayer[0]).toBe(10)
})

test('progress is reported at least every 50 lines', () => {
  const reports: SolveProgress[] = []
  const result = solve(baseInput({ totalBudgetMeters: 80 }), (progress) => reports.push(progress))
  const totalLines = result.linesPerLayer.reduce((sum, lines) => sum + lines, 0)
  expect(totalLines).toBeGreaterThan(100)
  const reportedLines = reports.map((report) => report.lines)
  expect(reportedLines[0]).toBeLessThanOrEqual(50)
  for (let index = 1; index < reportedLines.length; index++) {
    expect(reportedLines[index] - reportedLines[index - 1]).toBeLessThanOrEqual(50)
  }
  expect(reportedLines[reportedLines.length - 1]).toBe(totalLines)
})

const red: Rgb = [1, 0, 0]
const blue: Rgb = [0, 0, 1]

function redAndBlueTarget(): Float32Array {
  const target = new Float32Array(resolution * resolution * 3)
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) target.set(x < resolution / 2 ? red : blue, (y * resolution + x) * 3)
  }
  return target
}

test('records the global order of applied lines per layer', () => {
  const result = solve(baseInput({ target: redAndBlueTarget(), layerColors: [red, blue], totalBudgetMeters: 80 }))
  const totalLines = result.linesPerLayer.reduce((sum, lines) => sum + lines, 0)
  expect(totalLines).toBeGreaterThan(50)
  expect(result.lineOrder).toHaveLength(totalLines)
  const countsPerLayer = result.linesPerLayer.map((_, layer) => result.lineOrder.filter((entry) => entry === layer).length)
  expect(countsPerLayer).toEqual(result.linesPerLayer)
  expect(new Set(result.lineOrder).size).toBeGreaterThan(1)
})

test('line order is empty when no line improves the image', () => {
  const result = solve(baseInput({ target: targetWith(() => 1) }))
  expect(result.lineOrder).toEqual([])
})

function chordAngleDegrees(fromPin: number, toPin: number): number {
  const [fromX, fromY] = contactPoint(fromPin, 'cw', 'depart', frame, resolution)
  const [toX, toY] = contactPoint(toPin, 'cw', 'arrive', frame, resolution)
  const degrees = (Math.atan2(toY - fromY, toX - fromX) * 180) / Math.PI
  return ((degrees % 90) + 90) % 90
}

test('on a uniform gray target the solver does not prefer axis-aligned chords', () => {
  const result = solve(baseInput({ target: targetWith(() => 0.5), totalBudgetMeters: 120 }))
  const { start, steps } = result.sequences[0]
  const pins = [start.pin, ...steps.map((step) => step.pin)]
  let nearAxis = 0
  for (let index = 1; index < pins.length; index++) {
    const angle = chordAngleDegrees(pins[index - 1], pins[index])
    if (angle < 15 || angle > 75) nearAxis++
  }
  expect(steps.length).toBeGreaterThan(100)
  expect(nearAxis / steps.length).toBeLessThan(0.45)
})

test('solver coverage matches the coverage recomputed from its sequences', () => {
  const weights = uniformWeights()
  const result = solve(baseInput({ target: targetWith(() => 0.4), weights, layerColors: [black, [0.8, 0, 0]], totalBudgetMeters: 60 }))
  expect(result.meanCoverage).toBeGreaterThan(0.02)
  expect(result.meanCoverage).toBeCloseTo(meanCoverageOf(result.sequences, frame, weights), 4)
})

test('a black thread on a colored target lays the same lines regardless of how color differences are weighted', () => {
  const target = new Float32Array(resolution * resolution * 3)
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const value = 0.05 + 0.9 * (x / resolution) * (y / resolution)
      target.set([value, value * 0.6, value * 0.2], (y * resolution + x) * 3)
    }
  }
  const result = solve(baseInput({ target, metric: 'oklab', totalBudgetMeters: 15 }))
  const { start, steps } = result.sequences[0]
  expect([start.pin, ...steps.map((step) => step.pin)]).toEqual([6, 50, 5, 49, 4, 47, 2, 49, 6, 51, 4, 46, 3, 51, 8, 49, 7, 50, 4, 52, 5, 48, 1, 45, 5, 51, 2])
})
