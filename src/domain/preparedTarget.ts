import { cropToTarget } from './imageInput.ts'
import type { CropSquare } from './imageInput.ts'
import { composeSubject, prepParameters, smoothedForPrep } from './portraitPrep.ts'
import type { PortraitPrepSettings, PrepImage } from './portraitPrep.ts'
import { extractPrepInput, subjectCoverage } from './subjectMask.ts'
import type { GrayImage } from './subjectMask.ts'

export interface PrepSourceImage {
  width: number
  height: number
  rgba: Uint8ClampedArray
}

export interface PrepRequest {
  image: PrepSourceImage
  mask: GrayImage
  crop: CropSquare
  resolution: number
  settings: PortraitPrepSettings
}

export interface PreparedTarget {
  target: Float32Array
  coverage: Float32Array
}

const maximumWorkSize = 1000

export const prepWorkSize = (cropSize: number, resolution: number): number => Math.min(maximumWorkSize, Math.max(resolution, Math.round(cropSize)))

export interface CachedPrepRequest extends PrepRequest {
  sourceKey: string
}

const smoothedSubjectOf = ({ image, mask, crop, resolution, settings }: PrepRequest): PrepImage =>
  smoothedForPrep(extractPrepInput(image.rgba, image.width, image.height, mask, crop, prepWorkSize(crop.size, resolution)), settings)

function finishTarget(smoothed: PrepImage, { image, mask, crop, resolution, settings }: PrepRequest): PreparedTarget {
  const workSize = smoothed.size
  const prepped = composeSubject(smoothed, prepParameters(settings))
  return {
    target: cropToTarget(prepped, workSize, workSize, { left: 0, top: 0, size: workSize }, resolution),
    coverage: subjectCoverage(mask, image.width, image.height, crop, resolution),
  }
}

export const prepareTarget = (request: PrepRequest): PreparedTarget => finishTarget(smoothedSubjectOf(request), request)

const smoothingKeyOf = ({ sourceKey, crop, resolution, settings }: CachedPrepRequest): string =>
  JSON.stringify([sourceKey, crop, prepWorkSize(crop.size, resolution), settings.smoothing])

export function createTargetPreparer(): { prepare: (request: CachedPrepRequest) => PreparedTarget } {
  let cached: { key: string; smoothed: PrepImage } | null = null
  return {
    prepare(request) {
      const key = smoothingKeyOf(request)
      if (cached?.key !== key) cached = { key, smoothed: smoothedSubjectOf(request) }
      return finishTarget(cached.smoothed, request)
    },
  }
}
