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

export function createClassicSolver(gray: Uint8Array, size: number, settings: ClassicSettings): ClassicSolver {
  const { pinCount, minDistance, lineWeight, recentPinBlock } = settings
  const masked = whitenOutsideCircle(gray, size)
  const { starts, lengths, pixels } = buildLineCache(classicPinCoords(size, pinCount, settings.firstPinAngle), size, minDistance)
  const error = new Int32Array(size * size)
  for (let index = 0; index < error.length; index++) error[index] = 0xff - masked[index]
  const recentPins: number[] = []
  let pin = 0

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
    const key = bestPin * pinCount + pin
    const start = starts[key]
    const end = start + lengths[key]
    let previousPixel = -1
    for (let index = start; index < end; index++) {
      const pixel = pixels[index]
      if (pixel !== previousPixel) error[pixel] -= lineWeight
      previousPixel = pixel
    }
    recentPins.push(bestPin)
    if (recentPins.length > recentPinBlock) recentPins.shift()
    pin = bestPin
    return bestPin
  }

  return {
    get pin() {
      return pin
    },
    nextPin,
  }
}
