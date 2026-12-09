import { grayToWeights, weightsToGray } from '../domain/imageInput.ts'

export function encodeWeightsPng(weights: Float32Array, resolution: number): string {
  const gray = weightsToGray(weights)
  const rgba = new Uint8ClampedArray(resolution * resolution * 4)
  for (let index = 0; index < gray.length; index++) {
    rgba[index * 4] = gray[index]
    rgba[index * 4 + 1] = gray[index]
    rgba[index * 4 + 2] = gray[index]
    rgba[index * 4 + 3] = 255
  }
  const canvas = document.createElement('canvas')
  canvas.width = resolution
  canvas.height = resolution
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas nicht verfügbar')
  context.putImageData(new ImageData(rgba, resolution, resolution), 0, 0)
  return canvas.toDataURL('image/png')
}

export async function decodeWeightsPng(dataUrl: string, resolution: number): Promise<Float32Array> {
  const response = await fetch(dataUrl)
  const bitmap = await createImageBitmap(await response.blob())
  const canvas = document.createElement('canvas')
  canvas.width = resolution
  canvas.height = resolution
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Canvas nicht verfügbar')
  context.imageSmoothingEnabled = false
  context.drawImage(bitmap, 0, 0, resolution, resolution)
  bitmap.close()
  const rgba = context.getImageData(0, 0, resolution, resolution).data
  const gray = new Uint8ClampedArray(resolution * resolution)
  for (let index = 0; index < gray.length; index++) gray[index] = rgba[index * 4]
  return grayToWeights(gray)
}
