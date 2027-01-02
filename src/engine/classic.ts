import { linearToSrgb } from './color.ts'
import { openHookDirection, segmentLengthMm } from './geometry.ts'
import { meanCoverageOf } from './layerStack.ts'
import type { ResumeLines, SolveProgress, SolveResult } from './solver.ts'
import type { FrameConfig, LayerSequence, StringStep } from './types.ts'

export interface ClassicSettings {
  pinCount: number
  minDistance: number
  lineWeight: number
  recentPinBlock: number
  firstPinAngle: number
}

export const classicDefaults: ClassicSettings = {
  pinCount: 288,
  minDistance: 20,
  lineWeight: 15,
  recentPinBlock: 20,
  firstPinAngle: 0,
}

export interface ClassicSolver {
  readonly pin: number
  nextPin(): number
  applyPin(nextPin: number): void
}

function linspaceFloored(start: number, stop: number, count: number): Float64Array {
  const values = new Float64Array(count)
  if (count === 1) values[0] = Math.floor(start)
  if (count <= 1) return values
  const divisor = count - 1
  const delta = stop - start
  const step = delta / divisor
  for (let index = 0; index < count; index++) {
    values[index] = Math.floor(step === 0 ? (index / divisor) * delta + start : index * step + start)
  }
  values[count - 1] = Math.floor(stop)
  return values
}

export function classicPinCoords(size: number, pinCount: number, firstPinAngle = 0): [number, number][] {
  const center = size / 2
  const radius = size / 2 - 1 / 2
  return Array.from({ length: pinCount }, (_, pin) => {
    const angle = firstPinAngle + (2 * Math.PI * pin) / pinCount
    return [Math.floor(center + radius * Math.cos(angle)), Math.floor(center + radius * Math.sin(angle))]
  })
}

export function whitenOutsideCircle(gray: Uint8Array, size: number): Uint8Array {
  const masked = Uint8Array.from(gray)
  const half = size / 2
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      if ((row - half) ** 2 + (column - half) ** 2 > half * half) masked[row * size + column] = 0xff
    }
  }
  return masked
}

interface LineCache {
  starts: Int32Array
  lengths: Int32Array
  pixels: Int32Array
}

function buildLineCache(coords: [number, number][], size: number, minDistance: number): LineCache {
  const pinCount = coords.length
  const starts = new Int32Array(pinCount * pinCount)
  const lengths = new Int32Array(pinCount * pinCount)
  const sampleCount = (a: number, b: number) => {
    const [x0, y0] = coords[a]
    const [x1, y1] = coords[b]
    return Math.trunc(Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0)))
  }
  let total = 0
  for (let a = 0; a < pinCount; a++) {
    for (let b = a + minDistance; b < pinCount; b++) total += sampleCount(a, b)
  }
  const pixels = new Int32Array(total)
  let offset = 0
  for (let a = 0; a < pinCount; a++) {
    for (let b = a + minDistance; b < pinCount; b++) {
      const count = sampleCount(a, b)
      const xs = linspaceFloored(coords[a][0], coords[b][0], count)
      const ys = linspaceFloored(coords[a][1], coords[b][1], count)
      for (let index = 0; index < count; index++) pixels[offset + index] = ys[index] * size + xs[index]
      for (const key of [a * pinCount + b, b * pinCount + a]) {
        starts[key] = offset
        lengths[key] = count
      }
      offset += count
    }
  }
  return { starts, lengths, pixels }
}

export function createClassicSolver(gray: Uint8Array, size: number, settings: ClassicSettings, startPin = 0): ClassicSolver {
  const { pinCount, minDistance, lineWeight, recentPinBlock } = settings
  const masked = whitenOutsideCircle(gray, size)
  const { starts, lengths, pixels } = buildLineCache(classicPinCoords(size, pinCount, settings.firstPinAngle), size, minDistance)
  const error = new Int32Array(size * size)
  for (let index = 0; index < error.length; index++) error[index] = 0xff - masked[index]
  const recentPins: number[] = []
  let pin = startPin

  function applyPin(nextPin: number) {
    const key = nextPin * pinCount + pin
    const start = starts[key]
    const end = start + lengths[key]
    let previousPixel = -1
    for (let index = start; index < end; index++) {
      const pixel = pixels[index]
      if (pixel !== previousPixel) error[pixel] -= lineWeight
      previousPixel = pixel
    }
    recentPins.push(nextPin)
    if (recentPins.length > recentPinBlock) recentPins.shift()
    pin = nextPin
  }

  function nextPin(): number {
    let bestError = -Infinity
    let bestPin = -1
    for (let offset = minDistance; offset < pinCount - minDistance; offset++) {
      const candidate = (pin + offset) % pinCount
      if (recentPins.includes(candidate)) continue
      const key = candidate * pinCount + pin
      const start = starts[key]
      const end = start + lengths[key]
      let lineError = 0
      for (let index = start; index < end; index++) lineError += error[pixels[index]]
      if (lineError > bestError) {
        bestError = lineError
        bestPin = candidate
      }
    }
    if (bestPin < 0) return -1
    applyPin(bestPin)
    return bestPin
  }

  return {
    get pin() {
      return pin
    },
    nextPin,
    applyPin,
  }
}

export const classicResolution = 500
export const classicLineLimit = 20000

export interface ClassicLayout {
  firstPinAngle: number
  toAppPin: (classicPin: number) => number
  toClassicPin: (appPin: number) => number
}

export function classicLayout(pinCount: number): ClassicLayout {
  const shift = pinCount % 4 === 0 ? pinCount / 4 : 0
  return {
    firstPinAngle: shift > 0 ? 0 : -Math.PI / 2,
    toAppPin: (classicPin) => (classicPin + shift) % pinCount,
    toClassicPin: (appPin) => (appPin - shift + pinCount) % pinCount,
  }
}

const toSrgbByte = (linear: number): number => Math.round(linearToSrgb(Math.min(1, Math.max(0, linear))) * 255)

const openCvGray = (red: number, green: number, blue: number): number => (red * 4899 + green * 9617 + blue * 1868 + 8192) >> 14

function sampleBilinear(target: Float32Array, resolution: number, x: number, y: number, channel: number): number {
  const clampedX = Math.min(resolution - 1, Math.max(0, x))
  const clampedY = Math.min(resolution - 1, Math.max(0, y))
  const left = Math.floor(clampedX)
  const top = Math.floor(clampedY)
  const right = Math.min(resolution - 1, left + 1)
  const bottom = Math.min(resolution - 1, top + 1)
  const weightX = clampedX - left
  const weightY = clampedY - top
  const at = (column: number, row: number) => target[(row * resolution + column) * 3 + channel]
  const upper = at(left, top) * (1 - weightX) + at(right, top) * weightX
  const lower = at(left, bottom) * (1 - weightX) + at(right, bottom) * weightX
  return upper * (1 - weightY) + lower * weightY
}

export function classicGrayFromTarget(target: Float32Array, targetResolution: number, size: number): Uint8Array {
  const gray = new Uint8Array(size * size)
  const scale = targetResolution / size
  for (let row = 0; row < size; row++) {
    const sourceY = (row + 0.5) * scale - 0.5
    for (let column = 0; column < size; column++) {
      const sourceX = (column + 0.5) * scale - 0.5
      const channelByte = (channel: number) =>
        toSrgbByte(
          targetResolution === size
            ? target[(row * size + column) * 3 + channel]
            : sampleBilinear(target, targetResolution, sourceX, sourceY, channel),
        )
      gray[row * size + column] = openCvGray(channelByte(0), channelByte(1), channelByte(2))
    }
  }
  return gray
}

export interface ClassicSolveInput {
  frame: FrameConfig
  target: Float32Array
  targetResolution: number
  weights: Float32Array
  totalBudgetMeters?: number
  maxLines?: number
  resumeFrom?: ResumeLines
}

const PROGRESS_INTERVAL = 50
const OPEN_END_DIRECTION = 'cw'

export function solveClassic(
  input: ClassicSolveInput,
  onProgress?: (progress: SolveProgress) => void,
  shouldCancel?: () => boolean,
): SolveResult {
  const { frame } = input
  const layout = classicLayout(frame.pinCount)
  const resumed = input.resumeFrom?.sequences[0]
  const solver = createClassicSolver(
    classicGrayFromTarget(input.target, input.targetResolution, classicResolution),
    classicResolution,
    { ...classicDefaults, pinCount: frame.pinCount, minDistance: frame.minPinGap, firstPinAngle: layout.firstPinAngle },
    resumed === undefined ? 0 : layout.toClassicPin(resumed.start.pin),
  )
  const budget = input.totalBudgetMeters ?? Infinity
  const maxLines = input.maxLines ?? classicLineLimit
  const start: StringStep = resumed?.start ?? { pin: layout.toAppPin(solver.pin), direction: OPEN_END_DIRECTION }
  const steps: StringStep[] = []
  const lineMeters = (from: StringStep, to: StringStep): number => segmentLengthMm(from, to, frame) / 1000
  const stepBefore = (index: number): StringStep => (index === 0 ? start : steps[index - 1])
  let metersBeforeLastLine = 0
  let meters = 0
  for (const step of resumed?.steps ?? []) {
    metersBeforeLastLine = meters
    meters += lineMeters(stepBefore(steps.length), step)
    solver.applyPin(layout.toClassicPin(step.pin))
    steps.push(step)
  }

  const snapshot = (): SolveProgress => ({ lines: steps.length, metersPerLayer: [meters], sequences: [{ start, steps: steps.slice() }] })

  const finish = (stoppedBecause: SolveResult['stoppedBecause']): SolveResult => {
    onProgress?.(snapshot())
    const sequences: LayerSequence[] = [{ start, steps }]
    return {
      sequences,
      linesPerLayer: [steps.length],
      metersPerLayer: [meters],
      meanCoverage: meanCoverageOf(sequences, frame, input.weights),
      lineOrder: steps.map(() => 0),
      stoppedBecause,
    }
  }

  for (;;) {
    if (shouldCancel?.()) return finish('cancelled')
    if (steps.length >= maxLines) return finish('lineLimit')
    const classicPin = solver.nextPin()
    if (classicPin < 0) return finish('noGain')
    const step: StringStep = { pin: layout.toAppPin(classicPin), direction: OPEN_END_DIRECTION }
    const lastIndex = steps.length - 1
    let from = start
    let metersBeforeStep = 0
    if (lastIndex >= 0) {
      const beforeLast = stepBefore(lastIndex)
      const { pin } = steps[lastIndex]
      from = { pin, direction: openHookDirection(beforeLast.pin, pin, step.pin, frame.pinCount) }
      metersBeforeStep = metersBeforeLastLine + lineMeters(beforeLast, from)
    }
    const metersWithStep = metersBeforeStep + lineMeters(from, step)
    if (metersWithStep > budget) return finish('budget')
    if (lastIndex >= 0) steps[lastIndex] = from
    steps.push(step)
    metersBeforeLastLine = metersBeforeStep
    meters = metersWithStep
    if (steps.length % PROGRESS_INTERVAL === 0) onProgress?.(snapshot())
  }
}
