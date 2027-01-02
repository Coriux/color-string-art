import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import {
  classicDefaults,
  classicGrayFromTarget,
  classicLayout,
  classicPinCoords,
  classicResolution,
  createClassicSolver,
  solveClassic,
} from '../../src/engine/classic.ts'
import type { ClassicSolveInput } from '../../src/engine/classic.ts'
import { srgbToLinear } from '../../src/engine/color.ts'
import { contactPoint, countThreadsPerLayer, pinCenter, segmentLengthMm } from '../../src/engine/geometry.ts'
import type { FrameConfig, LayerSequence } from '../../src/engine/types.ts'
import { announce, buildSpinSteps } from '../../src/domain/spinSteps.ts'
import { defaultPinNumbering } from '../../src/domain/pinNumbering.ts'
import { truncateResult } from '../../src/domain/threadLength.ts'

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url))

const loadSyntheticGray = async () => {
  const { data, info } = await sharp(fixture('classic-synthetic.png')).grayscale().raw().toBuffer({ resolveWithObject: true })
  return { gray: new Uint8Array(data), size: info.width }
}

describe('classic solver core', () => {
  it('reproduces the original 2019 script pin for pin on the synthetic image', async () => {
    const { gray, size } = await loadSyntheticGray()
    const expected = JSON.parse(await readFile(fixture('classic-synthetic-expected.json'), 'utf8')) as number[]
    const solver = createClassicSolver(gray, size, classicDefaults)
    const sequence = [solver.pin]
    for (let line = 1; line < expected.length; line++) sequence.push(solver.nextPin())
    expect(sequence.length).toBe(3501)
    expect(sequence).toEqual(expected)
  }, 60_000)
})

describe('classic solver without a reachable pin', () => {
  it('reports -1 and keeps its position when the minimum distance leaves no candidate', () => {
    const size = 60
    const solver = createClassicSolver(new Uint8Array(size * size), size, { ...classicDefaults, pinCount: 40, minDistance: 20 })
    expect(solver.nextPin()).toBe(-1)
    expect(solver.pin).toBe(0)
  })
})

const uniformTarget = (resolution: number, srgb: [number, number, number]) => {
  const target = new Float32Array(resolution * resolution * 3)
  for (let pixel = 0; pixel < resolution * resolution; pixel++) {
    for (let channel = 0; channel < 3; channel++) target[pixel * 3 + channel] = srgbToLinear(srgb[channel] / 255)
  }
  return target
}

describe('classic grayscale input', () => {
  it('converts the linear target to sRGB gray with the OpenCV weights', () => {
    const cases: [[number, number, number], number][] = [
      [[255, 0, 0], 76],
      [[0, 255, 0], 150],
      [[0, 0, 255], 29],
      [[128, 128, 128], 128],
      [[200, 100, 50], 124],
    ]
    for (const [srgb, gray] of cases) {
      expect(classicGrayFromTarget(uniformTarget(4, srgb), 4, 4)[5]).toBe(gray)
    }
  })

  it('resamples the target to the classic working resolution', () => {
    const gray = classicGrayFromTarget(uniformTarget(4, [90, 90, 90]), 4, 10)
    expect(gray.length).toBe(100)
    expect(new Set(gray)).toEqual(new Set([90]))
  })

  it('keeps a dark left half on the left when upsampling', () => {
    const resolution = 4
    const target = uniformTarget(resolution, [255, 255, 255])
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution / 2; x++) target.fill(0, (y * resolution + x) * 3, (y * resolution + x) * 3 + 3)
    }
    const gray = classicGrayFromTarget(target, resolution, 8)
    expect(gray[3 * 8 + 0]).toBe(0)
    expect(gray[3 * 8 + 2]).toBe(0)
    expect(gray[3 * 8 + 5]).toBe(255)
    expect(gray[3 * 8 + 7]).toBe(255)
  })
})

const frameWith = (pinCount: number, overrides: Partial<FrameConfig> = {}): FrameConfig => ({
  pinCount,
  hoopDiameterMm: 630,
  nailDiameterMm: 2,
  threadDiameterMm: 0.22,
  minPinGap: 20,
  simResolution: 400,
  ...overrides,
})

describe('classic pin layout', () => {
  it.each([288, 290, 72])('places classic pin k on the app pin it maps to (%i pins)', (pinCount) => {
    const frame = frameWith(pinCount)
    const layout = classicLayout(pinCount)
    const coords = classicPinCoords(classicResolution, pinCount, layout.firstPinAngle)
    coords.forEach(([x, y], classicPin) => {
      const [appX, appY] = pinCenter(layout.toAppPin(classicPin), frame, classicResolution)
      expect(Math.hypot(appX - x, appY - y)).toBeLessThan(2)
    })
  })

  it('keeps the 2019 orientation for 288 pins: classic pin 0 at three o\'clock is app pin 72', () => {
    const layout = classicLayout(288)
    expect(layout.firstPinAngle).toBe(0)
    expect(layout.toAppPin(0)).toBe(72)
    expect(layout.toAppPin(216)).toBe(0)
  })
})

const portraitLikeTarget = (resolution: number) => {
  const target = uniformTarget(resolution, [230, 230, 230])
  const center = resolution / 2
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      if (Math.hypot(x - center * 0.8, y - center) < resolution * 0.25) target.fill(srgbToLinear(0.15), (y * resolution + x) * 3, (y * resolution + x) * 3 + 3)
    }
  }
  return target
}

const smallFrame = frameWith(72, { minPinGap: 8, simResolution: 120 })

const classicInput = (overrides: Partial<ClassicSolveInput> = {}): ClassicSolveInput => ({
  frame: smallFrame,
  target: portraitLikeTarget(60),
  targetResolution: 60,
  weights: new Float32Array(smallFrame.simResolution * smallFrame.simResolution).fill(1),
  totalBudgetMeters: 40,
  ...overrides,
})

const turnAt = (previousPin: number, pin: number, nextPin: number, frame: FrameConfig) => {
  const [[ax, ay], [bx, by], [cx, cy]] = [previousPin, pin, nextPin].map((entry) => pinCenter(entry, frame, classicResolution))
  return (bx - ax) * (cy - by) - (by - ay) * (cx - bx) > 0 ? 'cw' : 'ccw'
}

const sideOfLine = ([ax, ay]: number[], [bx, by]: number[], [px, py]: number[]) => (bx - ax) * (py - ay) - (by - ay) * (px - ax)

const segmentsCross = (a: number[], b: number[], c: number[], d: number[]) =>
  sideOfLine(a, b, c) * sideOfLine(a, b, d) < 0 && sideOfLine(c, d, a) * sideOfLine(c, d, b) < 0

const lengthsOf = (sequence: LayerSequence, frame: FrameConfig) =>
  sequence.steps.map((step, index) => segmentLengthMm(index === 0 ? sequence.start : sequence.steps[index - 1], step, frame) / 1000)

describe('solveClassic', () => {
  it('returns one black layer mapped from the core sequence', () => {
    const input = classicInput()
    const result = solveClassic(input)
    const layout = classicLayout(smallFrame.pinCount)
    const core = createClassicSolver(classicGrayFromTarget(input.target, 60, classicResolution), classicResolution, {
      ...classicDefaults,
      pinCount: 72,
      minDistance: 8,
      firstPinAngle: layout.firstPinAngle,
    })
    const [sequence] = result.sequences
    expect(result.sequences.length).toBe(1)
    expect(sequence.start).toEqual({ pin: layout.toAppPin(0), direction: 'cw' })
    const expectedPins = sequence.steps.map(() => layout.toAppPin(core.nextPin()))
    expect(sequence.steps.map((step) => step.pin)).toEqual(expectedPins)
    expect(result.lineOrder).toEqual(sequence.steps.map(() => 0))
    expect(result.linesPerLayer).toEqual([sequence.steps.length])
  })

  it.each([72, 73, 90])('wraps every nail in the turning direction of the thread, the last one clockwise (%i pins)', (pinCount) => {
    const frame = { ...smallFrame, pinCount }
    const [{ start, steps }] = solveClassic(classicInput({ frame })).sequences
    const path = [start, ...steps]
    const expected = steps.map((step, index) => (index === steps.length - 1 ? 'cw' : turnAt(path[index].pin, step.pin, path[index + 2].pin, frame)))
    expect(steps.map((step) => step.direction)).toEqual(expected)
    expect(new Set(expected)).toEqual(new Set(['cw', 'ccw']))
    expect(start.direction).toBe('cw')
  })

  it.each([72, 73, 288])('never crosses the arriving and the leaving thread at a nail (%i pins)', (pinCount) => {
    const frame = { ...smallFrame, pinCount, minPinGap: 8 }
    const [{ start, steps }] = solveClassic(classicInput({ frame })).sequences
    const path = [start, ...steps]
    const point = (index: number, role: 'arrive' | 'depart') => contactPoint(path[index].pin, path[index].direction, role, frame, classicResolution)
    const crossings = path.filter(
      (_, index) =>
        index > 0 &&
        index < path.length - 1 &&
        segmentsCross(point(index - 1, 'depart'), point(index, 'arrive'), point(index, 'depart'), point(index + 1, 'arrive')),
    )
    expect(steps.length).toBeGreaterThan(50)
    expect(crossings).toEqual([])
  })

  it('reports the meters of the final wrap directions, as the length slider counts them', () => {
    const result = solveClassic(classicInput())
    const counted = truncateResult({ sequences: result.sequences, lineOrder: result.lineOrder }, Infinity, smallFrame)
    expect(result.metersPerLayer).toEqual(counted.metersPerLayer)
    expect(truncateResult({ sequences: result.sequences, lineOrder: result.lineOrder }, 40, smallFrame).lineCount).toBe(result.lineOrder.length)
  })

  it('stops at the thread target with the app thread length', () => {
    const result = solveClassic(classicInput({ totalBudgetMeters: 40 }))
    const lengths = lengthsOf(result.sequences[0], smallFrame)
    const total = lengths.reduce((sum, length) => sum + length, 0)
    expect(result.stoppedBecause).toBe('budget')
    expect(result.metersPerLayer[0]).toBeCloseTo(total, 9)
    expect(total).toBeLessThanOrEqual(40)
    expect(total).toBeGreaterThan(40 - Math.max(...lengths) - 0.01)
  })

  it('stops at the hard line cap', () => {
    const result = solveClassic(classicInput({ totalBudgetMeters: 1e6, maxLines: 25 }))
    expect(result.stoppedBecause).toBe('lineLimit')
    expect(result.linesPerLayer).toEqual([25])
  })

  it('reports progress and can be cancelled', () => {
    const progress: number[] = []
    const result = solveClassic(
      classicInput({ totalBudgetMeters: 1e6 }),
      (next) => progress.push(next.lines),
      () => progress.length >= 2,
    )
    expect(result.stoppedBecause).toBe('cancelled')
    expect(progress.slice(0, 2)).toEqual([50, 100])
    expect(result.linesPerLayer).toEqual([100])
  })

  it('draws the same chords in the app preview as the classic raster', () => {
    const frame = frameWith(288, { simResolution: classicResolution })
    const input = classicInput({
      frame,
      weights: new Float32Array(classicResolution * classicResolution).fill(1),
      totalBudgetMeters: 60,
    })
    const result = solveClassic(input)
    const sequence = result.sequences[0]
    const layout = classicLayout(288)
    const coords = classicPinCoords(classicResolution, 288, layout.firstPinAngle)
    const toClassic = (appPin: number) => (appPin - layout.toAppPin(0) + 288) % 288
    const steps = [sequence.start, ...sequence.steps]
    for (let index = 1; index < steps.length; index++) {
      const depart = contactPoint(steps[index - 1].pin, steps[index - 1].direction, 'depart', frame, classicResolution)
      const arrive = contactPoint(steps[index].pin, steps[index].direction, 'arrive', frame, classicResolution)
      const [fromX, fromY] = coords[toClassic(steps[index - 1].pin)]
      const [toX, toY] = coords[toClassic(steps[index].pin)]
      expect(Math.hypot(depart[0] - fromX, depart[1] - fromY)).toBeLessThan(2.5)
      expect(Math.hypot(arrive[0] - toX, arrive[1] - toY)).toBeLessThan(2.5)
    }
    const [appCounts] = countThreadsPerLayer(result.sequences, frame, classicResolution)
    let classicPixels = 0
    let coveredPixels = 0
    for (let index = 1; index < steps.length; index++) {
      const [x0, y0] = coords[toClassic(steps[index - 1].pin)]
      const [x1, y1] = coords[toClassic(steps[index].pin)]
      const samples = Math.trunc(Math.hypot(x1 - x0, y1 - y0))
      for (let sample = 0; sample < samples; sample++) {
        const x = Math.floor(x0 + ((x1 - x0) * sample) / (samples - 1))
        const y = Math.floor(y0 + ((y1 - y0) * sample) / (samples - 1))
        classicPixels++
        let near = false
        for (let dy = -2; dy <= 2 && !near; dy++) {
          for (let dx = -2; dx <= 2 && !near; dx++) {
            const nx = x + dx
            const ny = y + dy
            if (nx >= 0 && ny >= 0 && nx < classicResolution && ny < classicResolution && appCounts[ny * classicResolution + nx] > 0) near = true
          }
        }
        if (near) coveredPixels++
      }
    }
    expect(classicPixels).toBeGreaterThan(1000)
    expect(coveredPixels / classicPixels).toBeGreaterThan(0.99)
  })
})

describe('classic result in String mode', () => {
  const frame = frameWith(288)
  const thread = { id: 'schwarz', name: 'Black', hex: '#151515' }
  const solved = () => solveClassic(classicInput({ frame, weights: new Float32Array(400 * 400).fill(1), totalBudgetMeters: 20 }))

  it('starts at three o\'clock for 288 pins and announces each pin with its wrap direction', () => {
    const { sequences } = solved()
    const spinSteps = buildSpinSteps(sequences, [thread], defaultPinNumbering, 288)
    expect(announce(spinSteps[0], 'long')).toBe('Black. Start at pin 72.')
    expect(spinSteps.slice(1).map((step) => announce(step, 'long'))).toEqual(
      sequences[0].steps.map(({ pin, direction }) => `${pin}, ${direction === 'cw' ? 'clockwise' : 'counterclockwise'}`),
    )
    expect(new Set(sequences[0].steps.map((step) => step.direction))).toEqual(new Set(['cw', 'ccw']))
  })

  it('announces the turn seen on the rim even when the pins are numbered counterclockwise from another start', () => {
    const spinSteps = buildSpinSteps(solved().sequences, [thread], { pinZeroIndex: 100, direction: 'ccw', firstLabel: 1 }, 288)
    const labels = spinSteps.map((step) => (step.kind === 'wrap' ? step.pinLabel : step.startPinLabel))
    const rimPins = labels.map((label) => (100 - (label - 1) + 288) % 288)
    for (let index = 1; index < spinSteps.length - 1; index++) {
      const turn = turnAt(rimPins[index - 1], rimPins[index], rimPins[index + 1], frame)
      expect(announce(spinSteps[index], 'long')).toBe(`${labels[index]}, ${turn === 'cw' ? 'clockwise' : 'counterclockwise'}`)
    }
  })
})
