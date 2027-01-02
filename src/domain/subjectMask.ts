import { fitWithin } from './imageInput.ts'
import type { CropSquare } from './imageInput.ts'
import type { PrepImage } from './portraitPrep.ts'

export interface GrayImage {
  width: number
  height: number
  values: Uint8ClampedArray
}

interface Region {
  left: number
  top: number
  width: number
  height: number
}

const maskStorageMaxSide = 1024
const opaqueAlphaLimit = 250
const transparentAlphaLimit = 5
const minimumAlphaShare = 0.01
const imageNetMean = [0.485, 0.456, 0.406]
const imageNetDeviation = [0.229, 0.224, 0.225]

export const maskStorageSize = (width: number, height: number): { width: number; height: number } => fitWithin(width, height, maskStorageMaxSide)

function overlapRange(start: number, end: number, limit: number): [number, number] {
  const clampedStart = Math.min(Math.max(start, 0), limit)
  const clampedEnd = Math.min(Math.max(end, 0), limit)
  if (clampedEnd - clampedStart > 1e-9) return [clampedStart, clampedEnd]
  const nearest = Math.min(Math.max(Math.floor(start), 0), limit - 1)
  return [nearest, nearest + 1]
}

function resamplePlane(
  read: (index: number) => number,
  sourceWidth: number,
  sourceHeight: number,
  region: Region,
  targetWidth: number,
  targetHeight: number,
): Float32Array {
  const result = new Float32Array(targetWidth * targetHeight)
  const stepX = region.width / targetWidth
  const stepY = region.height / targetHeight
  const averages = stepX >= 1 && stepY >= 1
  for (let outY = 0; outY < targetHeight; outY++) {
    for (let outX = 0; outX < targetWidth; outX++) {
      result[outY * targetWidth + outX] = averages
        ? areaAverage(read, sourceWidth, sourceHeight, region.left + outX * stepX, region.top + outY * stepY, stepX, stepY)
        : bilinear(read, sourceWidth, sourceHeight, region.left + (outX + 0.5) * stepX - 0.5, region.top + (outY + 0.5) * stepY - 0.5)
    }
  }
  return result
}

function areaAverage(read: (index: number) => number, width: number, height: number, left: number, top: number, stepX: number, stepY: number): number {
  const [fromY, toY] = overlapRange(top, top + stepY, height)
  const [fromX, toX] = overlapRange(left, left + stepX, width)
  let sum = 0
  let totalWeight = 0
  for (let y = Math.floor(fromY); y < Math.ceil(toY); y++) {
    const weightY = Math.min(y + 1, toY) - Math.max(y, fromY)
    for (let x = Math.floor(fromX); x < Math.ceil(toX); x++) {
      const weight = weightY * (Math.min(x + 1, toX) - Math.max(x, fromX))
      sum += read(y * width + x) * weight
      totalWeight += weight
    }
  }
  return sum / totalWeight
}

function bilinear(read: (index: number) => number, width: number, height: number, x: number, y: number): number {
  const clampedX = Math.min(width - 1, Math.max(0, x))
  const clampedY = Math.min(height - 1, Math.max(0, y))
  const leftX = Math.floor(clampedX)
  const topY = Math.floor(clampedY)
  const rightX = Math.min(width - 1, leftX + 1)
  const bottomY = Math.min(height - 1, topY + 1)
  const shareX = clampedX - leftX
  const shareY = clampedY - topY
  const top = read(topY * width + leftX) * (1 - shareX) + read(topY * width + rightX) * shareX
  const bottom = read(bottomY * width + leftX) * (1 - shareX) + read(bottomY * width + rightX) * shareX
  return top * (1 - shareY) + bottom * shareY
}

const fullRegion = (width: number, height: number): Region => ({ left: 0, top: 0, width, height })

const maskRegionOf = (mask: GrayImage, sourceWidth: number, sourceHeight: number, crop: CropSquare): Region => {
  const scaleX = mask.width / sourceWidth
  const scaleY = mask.height / sourceHeight
  return { left: crop.left * scaleX, top: crop.top * scaleY, width: crop.size * scaleX, height: crop.size * scaleY }
}

const toBytes = (values: Float32Array, scale: number): Uint8ClampedArray => Uint8ClampedArray.from(values, (value) => Math.round(value * scale))

export function resizeGray(image: GrayImage, width: number, height: number): GrayImage {
  const values = resamplePlane((index) => image.values[index], image.width, image.height, fullRegion(image.width, image.height), width, height)
  return { width, height, values: toBytes(values, 1) }
}

export function alphaMaskOf(rgba: Uint8ClampedArray, width: number, height: number): GrayImage | null {
  const pixelCount = width * height
  let translucentCount = 0
  let visibleCount = 0
  for (let index = 0; index < pixelCount; index++) {
    const alpha = rgba[index * 4 + 3]
    if (alpha < opaqueAlphaLimit) translucentCount++
    if (alpha > transparentAlphaLimit) visibleCount++
  }
  if (translucentCount < pixelCount * minimumAlphaShare || visibleCount < pixelCount * minimumAlphaShare) return null
  const alpha: GrayImage = { width, height, values: Uint8ClampedArray.from({ length: pixelCount }, (_, index) => rgba[index * 4 + 3]) }
  const storage = maskStorageSize(width, height)
  return storage.width === width && storage.height === height ? alpha : resizeGray(alpha, storage.width, storage.height)
}

export function modelInputTensor(rgba: Uint8ClampedArray, width: number, height: number, side: number): Float32Array {
  const plane = side * side
  const tensor = new Float32Array(3 * plane)
  for (let channel = 0; channel < 3; channel++) {
    const resized = resamplePlane((index) => rgba[index * 4 + channel] / 255, width, height, fullRegion(width, height), side, side)
    for (let index = 0; index < plane; index++) tensor[channel * plane + index] = (resized[index] - imageNetMean[channel]) / imageNetDeviation[channel]
  }
  return tensor
}

export function maskFromLogits(logits: Float32Array, side: number, width: number, height: number): GrayImage {
  const values = Uint8ClampedArray.from(logits.subarray(0, side * side), (logit) => Math.round(255 / (1 + Math.exp(-logit))))
  return resizeGray({ width: side, height: side, values }, width, height)
}

export function sampleMask(mask: GrayImage, sourceWidth: number, sourceHeight: number, x: number, y: number): number {
  const maskX = ((x + 0.5) * mask.width) / sourceWidth - 0.5
  const maskY = ((y + 0.5) * mask.height) / sourceHeight - 0.5
  return bilinear((index) => mask.values[index], mask.width, mask.height, maskX, maskY) / 255
}

export function subjectCoverage(mask: GrayImage, sourceWidth: number, sourceHeight: number, crop: CropSquare, resolution: number): Float32Array {
  const region = maskRegionOf(mask, sourceWidth, sourceHeight, crop)
  return resamplePlane((index) => mask.values[index] / 255, mask.width, mask.height, region, resolution, resolution)
}

export function extractPrepInput(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  mask: GrayImage,
  crop: CropSquare,
  workSize: number,
): PrepImage {
  const region: Region = { left: crop.left, top: crop.top, width: crop.size, height: crop.size }
  const rgb = new Float32Array(workSize * workSize * 3)
  for (let channel = 0; channel < 3; channel++) {
    const plane = resamplePlane((index) => rgba[index * 4 + channel] / 255, width, height, region, workSize, workSize)
    for (let index = 0; index < plane.length; index++) rgb[index * 3 + channel] = plane[index]
  }
  return { size: workSize, rgb, alpha: subjectCoverage(mask, width, height, crop, workSize) }
}

export function paintSubjectMask(
  mask: GrayImage,
  sourceWidth: number,
  sourceHeight: number,
  crop: CropSquare,
  resolution: number,
  x: number,
  y: number,
  radius: number,
  value: number,
): void {
  const sourceStep = crop.size / resolution
  const scaleX = mask.width / sourceWidth
  const scaleY = mask.height / sourceHeight
  const centerX = (crop.left + (x + 0.5) * sourceStep) * scaleX
  const centerY = (crop.top + (y + 0.5) * sourceStep) * scaleY
  const radiusX = radius * sourceStep * scaleX
  const radiusY = radius * sourceStep * scaleY
  const minY = Math.max(0, Math.floor(centerY - radiusY))
  const maxY = Math.min(mask.height - 1, Math.ceil(centerY + radiusY))
  const minX = Math.max(0, Math.floor(centerX - radiusX))
  const maxX = Math.min(mask.width - 1, Math.ceil(centerX + radiusX))
  for (let maskY = minY; maskY <= maxY; maskY++) {
    for (let maskX = minX; maskX <= maxX; maskX++) {
      const offsetX = (maskX + 0.5 - centerX) / radiusX
      const offsetY = (maskY + 0.5 - centerY) / radiusY
      if (offsetX * offsetX + offsetY * offsetY <= 1) mask.values[maskY * mask.width + maskX] = value
    }
  }
}

export function subjectShare(mask: GrayImage): number {
  let sum = 0
  for (const value of mask.values) sum += value
  return sum / (mask.values.length * 255)
}

const paintedLimit = 128

const fittedTo = (image: GrayImage, size: GrayImage): GrayImage =>
  image.width === size.width && image.height === size.height ? image : resizeGray(image, size.width, size.height)

export function withCorrections(detected: GrayImage, corrected: GrayImage, stroke: GrayImage | null): GrayImage {
  if (stroke === null) return detected
  const correctedValues = fittedTo(corrected, detected).values
  const strokeValues = fittedTo(stroke, detected).values
  return { ...detected, values: detected.values.map((value, index) => (strokeValues[index] >= paintedLimit ? correctedValues[index] : value)) }
}

export const mergeStrokes = (earlier: GrayImage | null, stroke: GrayImage): GrayImage =>
  earlier === null ? stroke : withCorrections(fittedTo(earlier, stroke), stroke, stroke)
