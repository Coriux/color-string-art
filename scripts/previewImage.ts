import sharp from 'sharp'

export async function writePixelsAsPng(pixels: Uint8ClampedArray, resolution: number, path: string): Promise<void> {
  await sharp(Buffer.from(pixels.buffer), {
    raw: { width: resolution, height: resolution, channels: 4 },
  })
    .png()
    .toFile(path)
}
