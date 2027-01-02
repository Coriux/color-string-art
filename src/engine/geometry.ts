import type { FrameConfig, LayerSequence, StringStep, WrapDirection } from './types.ts'

export function pinAngle(pin: number, pinCount: number): number {
  return -Math.PI / 2 + (2 * Math.PI * pin) / pinCount
}

export function pinCenter(pin: number, frame: FrameConfig, resolution: number): [number, number] {
  const angle = pinAngle(pin, frame.pinCount)
  const radius = resolution / 2 - 1
  return [
    resolution / 2 + radius * Math.cos(angle),
    resolution / 2 + radius * Math.sin(angle),
  ]
}

export function contactPoint(
  pin: number,
  direction: WrapDirection,
  role: 'arrive' | 'depart',
  frame: FrameConfig,
  resolution: number,
): [number, number] {
  const angle = pinAngle(pin, frame.pinCount)
  const [centerX, centerY] = pinCenter(pin, frame, resolution)
  const nailRadius = ((frame.nailDiameterMm / 2) * resolution) / frame.hoopDiameterMm
  const tangentX = -Math.sin(angle)
  const tangentY = Math.cos(angle)
  const sign = (direction === 'cw') === (role === 'depart') ? 1 : -1
  return [centerX + sign * nailRadius * tangentX, centerY + sign * nailRadius * tangentY]
}

export function rasterizeSegment(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  resolution: number,
  out: Int32Array,
): number {
  const deltaX = x1 - x0
  const deltaY = y1 - y0
  const stepCount = Math.max(1, Math.ceil(Math.max(Math.abs(deltaX), Math.abs(deltaY))))
  const maxIndex = resolution - 1
  let written = 0
  let previousIndex = -1
  for (let step = 0; step <= stepCount; step++) {
    const progress = step / stepCount
    const x = Math.min(maxIndex, Math.max(0, Math.round(x0 + deltaX * progress)))
    const y = Math.min(maxIndex, Math.max(0, Math.round(y0 + deltaY * progress)))
    const index = y * resolution + x
    if (index !== previousIndex) {
      out[written++] = index
      previousIndex = index
    }
  }
  return written
}

export function segmentLengthFactor(x0: number, y0: number, x1: number, y1: number): number {
  const majorExtent = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))
  return majorExtent === 0 ? 1 : Math.hypot(x1 - x0, y1 - y0) / majorExtent
}

export function segmentLengthMm(from: StringStep, to: StringStep, frame: FrameConfig): number {
  const resolution = frame.simResolution
  const [departX, departY] = contactPoint(from.pin, from.direction, 'depart', frame, resolution)
  const [arriveX, arriveY] = contactPoint(to.pin, to.direction, 'arrive', frame, resolution)
  const straightMm =
    (Math.hypot(arriveX - departX, arriveY - departY) * frame.hoopDiameterMm) / resolution
  return straightMm + (Math.PI * frame.nailDiameterMm) / 2
}

export function pinGap(a: number, b: number, pinCount: number): number {
  const difference = Math.abs(a - b) % pinCount
  return Math.min(difference, pinCount - difference)
}

export function openHookDirection(previousPin: number, pin: number, nextPin: number, pinCount: number): WrapDirection {
  const counterclockwiseDistance = (other: number) => (pin - other + pinCount) % pinCount
  return counterclockwiseDistance(nextPin) < counterclockwiseDistance(previousPin) ? 'ccw' : 'cw'
}

export function countThreadsPerLayer(
  sequences: LayerSequence[],
  frame: FrameConfig,
  resolution: number,
): Float32Array[] {
  const raster = new Int32Array(2 * resolution)
  return sequences.map((sequence) => {
    const counts = new Float32Array(resolution * resolution)
    let previous = sequence.start
    for (const step of sequence.steps) {
      const [departX, departY] = contactPoint(
        previous.pin,
        previous.direction,
        'depart',
        frame,
        resolution,
      )
      const [arriveX, arriveY] = contactPoint(step.pin, step.direction, 'arrive', frame, resolution)
      const written = rasterizeSegment(departX, departY, arriveX, arriveY, resolution, raster)
      const lengthFactor = segmentLengthFactor(departX, departY, arriveX, arriveY)
      for (let index = 0; index < written; index++) counts[raster[index]] += lengthFactor
      previous = step
    }
    return counts
  })
}
