import { linearToSrgb } from '../engine/color.ts'

const toSrgbByte = (linear: number): number => Math.round(Math.min(1, Math.max(0, linearToSrgb(linear))) * 255)

export function targetToRgba(target: Float32Array, resolution: number): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(resolution * resolution * 4)
  for (let index = 0; index < resolution * resolution; index++) {
    rgba[index * 4] = toSrgbByte(target[index * 3])
    rgba[index * 4 + 1] = toSrgbByte(target[index * 3 + 1])
    rgba[index * 4 + 2] = toSrgbByte(target[index * 3 + 2])
    rgba[index * 4 + 3] = 255
  }
  return rgba
}

export function drawTarget(canvas: HTMLCanvasElement | null, target: Float32Array, resolution: number): void {
  const context = canvas?.getContext('2d')
  if (!context) return
  context.putImageData(new ImageData(targetToRgba(target, resolution), resolution, resolution), 0, 0)
}
