import { contactPoint, pinCenter, pinGap, rasterizeSegment, segmentLengthFactor, segmentLengthMm } from './geometry.ts'
import { LayerStack, threadCoverageFor } from './layerStack.ts'
import type { ErrorMetric } from './layerStack.ts'
import type { FrameConfig, LayerSequence, Rgb, StringStep, WrapDirection } from './types.ts'

export interface SolveInput {
  frame: FrameConfig
  layerColors: Rgb[]
  background: Rgb
  target: Float32Array
  weights: Float32Array
  metric: ErrorMetric
  chromaWeight?: number
  totalBudgetMeters?: number
  layerBudgetMeters?: (number | undefined)[]
  resumeFrom?: ResumeLines
}

export interface ResumeLines {
  sequences: LayerSequence[]
  lineOrder: number[]
}

export interface SolveProgress {
  lines: number
  metersPerLayer: number[]
  sequences: LayerSequence[]
}

export interface SolveResult {
  sequences: LayerSequence[]
  linesPerLayer: number[]
  metersPerLayer: number[]
  meanCoverage: number
  lineOrder: number[]
  stoppedBecause: 'noGain' | 'budget' | 'lineLimit' | 'cancelled'
}

interface Candidate {
  layer: number
  step: StringStep
  gain: number
  lengthMeters: number
}

const MINIMUM_GAIN = 1e-9
const PROGRESS_INTERVAL = 50
const DIRECTIONS: WrapDirection[] = ['cw', 'ccw']

export function solve(
  input: SolveInput,
  onProgress?: (progress: SolveProgress) => void,
  shouldCancel?: () => boolean,
): SolveResult {
  const { frame, layerColors } = input
  const resolution = frame.simResolution
  const layerCount = layerColors.length
  const stack = new LayerStack(
    resolution,
    layerColors,
    input.background,
    threadCoverageFor(frame, resolution),
    input.target,
    input.weights,
    input.metric,
    input.chromaWeight,
  )
  const raster = new Int32Array(2 * resolution)
  const centers = Array.from({ length: frame.pinCount }, (_, pin) =>
    pinCenter(pin, frame, resolution),
  )

  function isWindable(current: number, previous: number, candidate: number): boolean {
    return (
      candidate !== previous && pinGap(current, candidate, frame.pinCount) >= frame.minPinGap
    )
  }

  function gainBetween(layer: number, fromX: number, fromY: number, toX: number, toY: number) {
    const count = rasterizeSegment(fromX, fromY, toX, toY, resolution, raster)
    return stack.gainForSegment(layer, raster, count, segmentLengthFactor(fromX, fromY, toX, toY))
  }

  function chooseStartPin(layer: number): number {
    let bestPin = 0
    let bestGain = -Infinity
    for (let pin = 0; pin < frame.pinCount; pin++) {
      const [departX, departY] = contactPoint(pin, 'cw', 'depart', frame, resolution)
      let fanGain = 0
      for (let target = 0; target < frame.pinCount; target++) {
        if (pinGap(pin, target, frame.pinCount) < frame.minPinGap) continue
        const gain = gainBetween(layer, departX, departY, centers[target][0], centers[target][1])
        if (gain > fanGain) fanGain = gain
      }
      if (fanGain > bestGain) {
        bestGain = fanGain
        bestPin = pin
      }
    }
    return bestPin
  }

  const resumeFrom = input.resumeFrom
  const sequences: LayerSequence[] = layerColors.map((_, layer) => ({
    start: resumeFrom?.sequences[layer]?.start ?? { pin: chooseStartPin(layer), direction: 'cw' },
    steps: [],
  }))
  const previousPins = new Array<number>(layerCount).fill(-1)
  const metersPerLayer = new Array<number>(layerCount).fill(0)
  const capped = new Array<boolean>(layerCount).fill(false)
  const layerBudgets = input.layerBudgetMeters ?? []
  const lineOrder: number[] = []
  let totalMeters = 0
  let lines = 0

  function currentStep(layer: number): StringStep {
    const { start, steps } = sequences[layer]
    return steps.length === 0 ? start : steps[steps.length - 1]
  }

  function bestCandidate(layer: number): Candidate | undefined {
    const current = currentStep(layer)
    const [departX, departY] = contactPoint(current.pin, current.direction, 'depart', frame, resolution)
    let bestPin = -1
    let bestGain = MINIMUM_GAIN
    for (let pin = 0; pin < frame.pinCount; pin++) {
      if (!isWindable(current.pin, previousPins[layer], pin)) continue
      const gain = gainBetween(layer, departX, departY, centers[pin][0], centers[pin][1])
      if (gain > bestGain) {
        bestGain = gain
        bestPin = pin
      }
    }
    if (bestPin < 0) return undefined
    let best: Candidate | undefined
    for (const direction of DIRECTIONS) {
      const [arriveX, arriveY] = contactPoint(bestPin, direction, 'arrive', frame, resolution)
      const gain = gainBetween(layer, departX, departY, arriveX, arriveY)
      if (gain > MINIMUM_GAIN && (best === undefined || gain > best.gain)) {
        const step = { pin: bestPin, direction }
        best = {
          layer,
          step,
          gain,
          lengthMeters: segmentLengthMm(current, step, frame) / 1000,
        }
      }
    }
    return best
  }

  function exceedsLayerBudget(candidate: Candidate): boolean {
    const budget = layerBudgets[candidate.layer]
    return budget !== undefined && metersPerLayer[candidate.layer] + candidate.lengthMeters > budget
  }

  function snapshot(): SolveProgress {
    return {
      lines,
      metersPerLayer: metersPerLayer.slice(),
      sequences: sequences.map(({ start, steps }) => ({ start, steps: steps.slice() })),
    }
  }

  function finish(stoppedBecause: SolveResult['stoppedBecause']): SolveResult {
    onProgress?.(snapshot())
    return {
      sequences,
      linesPerLayer: sequences.map(({ steps }) => steps.length),
      metersPerLayer,
      meanCoverage: stack.meanCoverage(),
      lineOrder,
      stoppedBecause,
    }
  }

  function applyStep(layer: number, step: StringStep, lengthMeters: number) {
    const current = currentStep(layer)
    const [departX, departY] = contactPoint(current.pin, current.direction, 'depart', frame, resolution)
    const [arriveX, arriveY] = contactPoint(step.pin, step.direction, 'arrive', frame, resolution)
    const count = rasterizeSegment(departX, departY, arriveX, arriveY, resolution, raster)
    stack.applySegment(layer, raster, count, segmentLengthFactor(departX, departY, arriveX, arriveY))
    previousPins[layer] = current.pin
    sequences[layer].steps.push(step)
    lineOrder.push(layer)
    metersPerLayer[layer] += lengthMeters
    totalMeters += lengthMeters
    lines++
  }

  if (resumeFrom !== undefined) {
    const replayed = new Array<number>(layerCount).fill(0)
    for (const layer of resumeFrom.lineOrder) {
      const step = resumeFrom.sequences[layer].steps[replayed[layer]++]
      applyStep(layer, step, segmentLengthMm(currentStep(layer), step, frame) / 1000)
    }
  }

  const totalBudget = input.totalBudgetMeters

  for (;;) {
    if (shouldCancel?.()) return finish('cancelled')
    let winner: Candidate | undefined
    for (let layer = 0; layer < layerCount; layer++) {
      if (capped[layer]) continue
      const candidate = bestCandidate(layer)
      if (candidate === undefined) continue
      if (exceedsLayerBudget(candidate)) {
        capped[layer] = true
        continue
      }
      if (winner === undefined || candidate.gain > winner.gain) winner = candidate
    }
    if (winner === undefined) return finish(capped.every(Boolean) ? 'budget' : 'noGain')
    if (totalBudget !== undefined && totalMeters + winner.lengthMeters > totalBudget) {
      return finish('budget')
    }

    applyStep(winner.layer, winner.step, winner.lengthMeters)
    if (lines % PROGRESS_INTERVAL === 0) onProgress?.(snapshot())
  }
}
