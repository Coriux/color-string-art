import type { GrayImage } from '../domain/subjectMask.ts'

export function encodeMaskPng(mask: GrayImage): string {
  const rgba = new Uint8ClampedArray(mask.width * mask.height * 4)
  for (let index = 0; index < mask.values.length; index++) {
    rgba[index * 4] = mask.values[index]
    rgba[index * 4 + 1] = mask.values[index]
    rgba[index * 4 + 2] = mask.values[index]
    rgba[index * 4 + 3] = 255
  }
  const canvas = document.createElement('canvas')
  canvas.width = mask.width
  canvas.height = mask.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas unavailable')
  context.putImageData(new ImageData(rgba, mask.width, mask.height), 0, 0)
  return canvas.toDataURL('image/png')
}

export async function decodeMaskPng(dataUrl: string): Promise<GrayImage> {
  const response = await fetch(dataUrl)
  const bitmap = await createImageBitmap(await response.blob())
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Canvas unavailable')
  context.drawImage(bitmap, 0, 0)
  const { width, height } = bitmap
  bitmap.close()
  const rgba = context.getImageData(0, 0, width, height).data
  return { width, height, values: Uint8ClampedArray.from({ length: width * height }, (_, index) => rgba[index * 4]) }
}
