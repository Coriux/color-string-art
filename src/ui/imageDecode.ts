export interface DecodedImage {
  width: number
  height: number
  rgba: Uint8ClampedArray
}

export async function decodeImageDataUrl(dataUrl: string): Promise<DecodedImage> {
  const response = await fetch(dataUrl)
  const bitmap = await createImageBitmap(await response.blob())
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Canvas nicht verfügbar')
  context.drawImage(bitmap, 0, 0)
  const { width, height } = bitmap
  bitmap.close()
  return { width, height, rgba: context.getImageData(0, 0, width, height).data }
}
