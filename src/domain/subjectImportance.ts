import { circleWeights, excludedWeight, importantWeight, normalWeight } from './imageInput.ts'
import type { CropSquare } from './imageInput.ts'
import { hashText, isPortraitPrepActive, projectPortraitPrep } from './project.ts'
import type { Project } from './project.ts'
import { subjectCoverage } from './subjectMask.ts'
import type { GrayImage } from './subjectMask.ts'

const subjectCoverageThreshold = 0.5
const subjectSeamShare = 0.015

export function subjectImportanceRegion(mask: GrayImage, sourceWidth: number, sourceHeight: number, crop: CropSquare, resolution: number): Uint8Array {
  const coverage = subjectCoverage(mask, sourceWidth, sourceHeight, crop, resolution)
  const radius = Math.max(1, Math.round(subjectSeamShare * resolution))
  const offsets: [number, number][] = []
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) if (dx * dx + dy * dy <= radius * radius) offsets.push([dx, dy])
  const region = new Uint8Array(coverage.length)
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      if (coverage[y * resolution + x] < subjectCoverageThreshold) continue
      for (const [dx, dy] of offsets) {
        const sampleX = x + dx
        const sampleY = y + dy
        if (sampleX >= 0 && sampleX < resolution && sampleY >= 0 && sampleY < resolution) region[sampleY * resolution + sampleX] = 1
      }
    }
  }
  return region
}

export const withSubjectMark = (weights: Float32Array, painted: Uint8Array, region: Uint8Array | null): Float32Array =>
  weights.map((weight, index) => {
    if (painted[index] === 1 || weight === excludedWeight) return weight
    return region?.[index] === 1 ? importantWeight : normalWeight
  })

export function inferPaintedPixels(weights: Float32Array, resolution: number, region: Uint8Array | null): Uint8Array {
  const markedRegion = region !== null && weights.some((weight, index) => region[index] === 1 && weight === importantWeight) ? region : null
  const untouched = withSubjectMark(circleWeights(resolution), new Uint8Array(weights.length), markedRegion)
  return Uint8Array.from(weights, (weight, index) => (weight === untouched[index] ? 0 : 1))
}

export const mergePainted = (painted: Uint8Array | undefined, stroke: Uint8Array | null, pixelCount: number): Uint8Array =>
  stroke === null ? new Uint8Array(pixelCount) : stroke.map((touched, index) => touched | (painted?.[index] ?? 0))

export const isSubjectMarked = (project: Project): boolean => isPortraitPrepActive(project) && projectPortraitPrep(project).markSubjectImportant

export const subjectMarkKeyOf = (project: Project): string =>
  isSubjectMarked(project) ? JSON.stringify([hashText(project.subjectMaskPng ?? ''), project.crop.left, project.crop.top, project.crop.size, project.frame.simResolution]) : ''

export const adoptSubjectMark = (project: Project): Project =>
  project.subjectMarkKey === undefined ? { ...project, subjectMarkKey: subjectMarkKeyOf(project) } : project
