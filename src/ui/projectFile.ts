import { defaultErrorMetric } from '../engine/types.ts'
import type { FrameConfig } from '../engine/types.ts'
import { cropToTarget } from '../domain/imageInput.ts'
import type { CropSquare } from '../domain/imageInput.ts'
import { neutralAdjustments } from '../domain/imageAdjustments.ts'
import { defaultPortraitPrep } from '../domain/portraitPrep.ts'
import { defaultPinNumbering } from '../domain/pinNumbering.ts'
import { serializeProject } from '../domain/project.ts'
import type { Project } from '../domain/project.ts'
import { decodeImageDataUrl } from './imageDecode.ts'
import type { DecodedImage } from './imageDecode.ts'
import { decodeWeightsPng } from './weightsPng.ts'
import { inferPaintedPixels, isSubjectMarked, subjectImportanceRegion } from '../domain/subjectImportance.ts'
import { decodeMaskPng, encodeMaskPng } from './maskPng.ts'
import type { GrayImage } from '../domain/subjectMask.ts'

export const defaultFrame: FrameConfig = {
  pinCount: 288,
  hoopDiameterMm: 630,
  nailDiameterMm: 2,
  threadDiameterMm: 0.22,
  minPinGap: 20,
  simResolution: 400,
}

export const defaultTotalBudgetMeters = 2000

export const fileNameWithoutExtension = (fileName: string): string => fileName.replace(/\.[^./\\]+$/, '')

export const createProject = (
  name: string,
  sourceImageDataUrl: string,
  crop: CropSquare,
  weightsPng: string,
  subjectMaskPng?: string,
): Project => ({
  schemaVersion: 1,
  id: crypto.randomUUID(),
  name,
  createdAt: new Date().toISOString(),
  sourceImageDataUrl,
  crop,
  weightsPng,
  frame: { ...defaultFrame },
  background: '#FFFFFF',
  numbering: { ...defaultPinNumbering },
  threads: [],
  metric: defaultErrorMetric,
  totalBudgetMeters: defaultTotalBudgetMeters,
  layerBudgetMeters: [],
  adjustments: { ...neutralAdjustments },
  focusMode: false,
  colorfulPalette: false,
  portraitPrep: { ...defaultPortraitPrep },
  subjectMarkKey: '',
  engine: 'layered',
  ...(subjectMaskPng === undefined ? {} : { subjectMaskPng }),
  progressBySequencesHash: {},
  archivedResults: {},
})

export interface LoadedProjectData {
  image: DecodedImage
  weights: Float32Array
  target: Float32Array
  painted?: Uint8Array
  subjectMask?: GrayImage
}

export const computeTarget = (image: DecodedImage, crop: CropSquare, resolution: number): Float32Array =>
  cropToTarget(image.rgba, image.width, image.height, crop, resolution)

const paintedThreshold = 128

async function loadPaintedPixels(project: Project, image: DecodedImage, weights: Float32Array, subjectMask: GrayImage | undefined): Promise<Uint8Array> {
  if (project.paintedMaskPng !== undefined) {
    const { values } = await decodeMaskPng(project.paintedMaskPng)
    if (values.length === weights.length) return Uint8Array.from(values, (value) => (value >= paintedThreshold ? 1 : 0))
  }
  const resolution = project.frame.simResolution
  const hasUnrecordedMark = project.subjectMarkKey !== '' && subjectMask !== undefined && isSubjectMarked(project)
  const region = hasUnrecordedMark ? subjectImportanceRegion(subjectMask, image.width, image.height, project.crop, resolution) : null
  return inferPaintedPixels(weights, resolution, region)
}

export const encodePaintedPng = (painted: Uint8Array, resolution: number): string =>
  encodeMaskPng({ width: resolution, height: resolution, values: Uint8ClampedArray.from(painted, (touched) => touched * 255) })

export async function loadProjectData(project: Project): Promise<LoadedProjectData> {
  const image = await decodeImageDataUrl(project.sourceImageDataUrl)
  const weights = await decodeWeightsPng(project.weightsPng, project.frame.simResolution)
  const subjectMask = project.subjectMaskPng === undefined ? undefined : await decodeMaskPng(project.subjectMaskPng)
  const painted = await loadPaintedPixels(project, image, weights, subjectMask)
  return { image, weights, painted, target: computeTarget(image, project.crop, project.frame.simResolution), ...(subjectMask ? { subjectMask } : {}) }
}

const invalidFileNameCharacters = /[\\/:*?"<>|]/g
const firstPrintableCharCode = 32
const fallbackFileName = 'Project'
const objectUrlRevokeDelayMs = 1000

export const sanitizeFileName = (name: string): string => {
  const printable = Array.from(name)
    .filter((character) => character.charCodeAt(0) >= firstPrintableCharCode)
    .join('')
  const cleaned = printable.replace(invalidFileNameCharacters, '').trim()
  return cleaned === '' ? fallbackFileName : cleaned
}

export function downloadProject(project: Project): void {
  const blob = new Blob([serializeProject(project)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${sanitizeFileName(project.name)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), objectUrlRevokeDelayMs)
}
