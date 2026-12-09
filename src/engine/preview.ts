import { linearToSrgb } from './color.ts'
import { contactPoint, rasterizeSegment } from './geometry.ts'
import { threadCoverageFor } from './layerStack.ts'
import type { FrameConfig, LayerSequence, Rgb } from './types.ts'

const OUTSIDE_VALUE = 0xee

function countThreadsPerLayer(
  sequences: LayerSequence[],
  frame: FrameConfig,
  resolution: number,
): Uint16Array[] {
  const raster = new Int32Array(2 * resolution)
  return sequences.map((sequence) => {
    const counts = new Uint16Array(resolution * resolution)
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
      for (let index = 0; index < written; index++) counts[raster[index]]++
      previous = step
    }
    return counts
  })
}

function toByte(linearValue: number): number {
  return Math.round(linearToSrgb(Math.min(1, Math.max(0, linearValue))) * 255)
}

export function renderPreview(
  sequences: LayerSequence[],
  layerColors: Rgb[],
  background: Rgb,
  frame: FrameConfig,
  resolution: number,
): Uint8ClampedArray {
  const threadCoverage = threadCoverageFor(frame, resolution)
  const countsPerLayer = countThreadsPerLayer(sequences, frame, resolution)
  const pixels = new Uint8ClampedArray(resolution * resolution * 4)
  const radius = resolution / 2
  const center = (resolution - 1) / 2
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const pixel = y * resolution + x
      const base = pixel * 4
      pixels[base + 3] = 255
      if (Math.hypot(x - center, y - center) > radius) {
        pixels[base] = OUTSIDE_VALUE
        pixels[base + 1] = OUTSIDE_VALUE
        pixels[base + 2] = OUTSIDE_VALUE
        continue
      }
      let red = background[0]
      let green = background[1]
      let blue = background[2]
      for (let layer = 0; layer < countsPerLayer.length; layer++) {
        const count = countsPerLayer[layer][pixel]
        if (count === 0) continue
        const coverage = 1 - Math.pow(1 - threadCoverage, count)
        const keep = 1 - coverage
        const color = layerColors[layer]
        red = red * keep + color[0] * coverage
        green = green * keep + color[1] * coverage
        blue = blue * keep + color[2] * coverage
      }
      pixels[base] = toByte(red)
      pixels[base + 1] = toByte(green)
      pixels[base + 2] = toByte(blue)
    }
  }
  return pixels
}
