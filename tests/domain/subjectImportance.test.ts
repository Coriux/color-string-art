import { describe, expect, it } from 'vitest'
import { circleWeights } from '../../src/domain/imageInput.ts'
import { defaultPortraitPrep } from '../../src/domain/portraitPrep.ts'
import type { Project } from '../../src/domain/project.ts'
import { adoptSubjectMark, inferPaintedPixels, mergePainted, subjectImportanceRegion, subjectMarkKeyOf, withSubjectMark } from '../../src/domain/subjectImportance.ts'
import { createProject } from '../../src/ui/projectFile.ts'

const resolution = 40
const crop = { left: 0, top: 0, size: resolution }
const at = (x: number, y: number) => y * resolution + x

const discMask = (centerX: number, radius: number) => ({
  width: resolution,
  height: resolution,
  values: Uint8ClampedArray.from({ length: resolution * resolution }, (_, index) =>
    Math.hypot((index % resolution) - centerX, Math.floor(index / resolution) - 20) <= radius ? 255 : 0,
  ),
})

const regionOf = (centerX: number, radius: number) => subjectImportanceRegion(discMask(centerX, radius), resolution, resolution, crop, resolution)
const nothingPainted = () => new Uint8Array(resolution * resolution)

const paint = (weights: Float32Array, painted: Uint8Array, pixel: number, value: number) => {
  weights[pixel] = value
  painted[pixel] = 1
}

describe('withSubjectMark', () => {
  it('marks the subject and a thin seam around it as important', () => {
    const weights = withSubjectMark(circleWeights(resolution), nothingPainted(), regionOf(20, 8))
    expect(weights[at(20, 20)]).toBe(4)
    expect(weights[at(28, 20)]).toBe(4)
    expect(weights[at(29, 20)]).toBe(4)
    expect(weights[at(34, 20)]).toBe(1)
    expect(weights[0]).toBe(0)
  })

  it('keeps every hand-painted stroke inside and outside the subject and does not mutate the input', () => {
    const original = circleWeights(resolution)
    const painted = nothingPainted()
    paint(original, painted, at(20, 20), 0.25)
    paint(original, painted, at(21, 20), 1)
    paint(original, painted, at(22, 20), 4)
    paint(original, painted, at(35, 20), 4)
    const marked = withSubjectMark(original, painted, regionOf(20, 8))
    expect([marked[at(20, 20)], marked[at(21, 20)], marked[at(22, 20)], marked[at(35, 20)]]).toEqual([0.25, 1, 4, 4])
    expect(original[at(23, 20)]).toBe(1)
    const cleared = withSubjectMark(marked, painted, null)
    expect([cleared[at(20, 20)], cleared[at(21, 20)], cleared[at(22, 20)], cleared[at(23, 20)], cleared[at(35, 20)]]).toEqual([0.25, 1, 4, 1, 4])
  })

  it('takes the automatic mark from areas that left the subject', () => {
    const wide = withSubjectMark(circleWeights(resolution), nothingPainted(), regionOf(20, 12))
    const narrow = withSubjectMark(wide, nothingPainted(), regionOf(20, 5))
    expect(wide[at(30, 20)]).toBe(4)
    expect(narrow[at(30, 20)]).toBe(1)
    expect(narrow[at(20, 20)]).toBe(4)
  })
})

describe('inferPaintedPixels', () => {
  it('recognizes the strokes of a project saved before strokes were recorded', () => {
    const saved = withSubjectMark(circleWeights(resolution), nothingPainted(), regionOf(20, 8))
    saved[at(20, 20)] = 0.25
    saved[at(21, 20)] = 1
    saved[at(35, 20)] = 4
    const painted = inferPaintedPixels(saved, resolution, regionOf(20, 8))
    expect([painted[at(20, 20)], painted[at(21, 20)], painted[at(35, 20)]]).toEqual([1, 1, 1])
    expect(painted.reduce((total, value) => total + value, 0)).toBe(3)
    expect(withSubjectMark(saved, painted, regionOf(20, 8))).toEqual(saved)
  })

  it('does not take an unmarked subject for an erased one', () => {
    const painted = inferPaintedPixels(circleWeights(resolution), resolution, regionOf(20, 8))
    expect(painted.every((value) => value === 0)).toBe(true)
  })

  it('treats every weight other than normal as painted without a subject', () => {
    const saved = circleWeights(resolution)
    saved[at(20, 20)] = 4
    const painted = inferPaintedPixels(saved, resolution, null)
    expect(painted[at(20, 20)]).toBe(1)
    expect(painted.reduce((total, value) => total + value, 0)).toBe(1)
  })
})

describe('mergePainted', () => {
  it('adds a stroke and starts over after a reset', () => {
    expect(Array.from(mergePainted(Uint8Array.from([1, 0, 0]), Uint8Array.from([0, 1, 0]), 3))).toEqual([1, 1, 0])
    expect(Array.from(mergePainted(undefined, Uint8Array.from([0, 1, 0]), 3))).toEqual([0, 1, 0])
    expect(Array.from(mergePainted(Uint8Array.from([1, 0, 0]), null, 3))).toEqual([0, 0, 0])
  })
})

describe('subjectMarkKeyOf', () => {
  const project = (changes: Partial<Project> = {}): Project => ({
    ...createProject('Cat', 'data:image/png;base64,', crop, 'data:image/png;base64,', 'data:image/png;base64,MASK'),
    portraitPrep: { ...defaultPortraitPrep, enabled: true },
    ...changes,
  })

  it('changes with the mask, the crop and the switches but not with the look', () => {
    const key = subjectMarkKeyOf(project())
    expect(key).not.toBe('')
    expect(subjectMarkKeyOf(project({ portraitPrep: { ...defaultPortraitPrep, enabled: true, backgroundGray: 40 } }))).toBe(key)
    expect(subjectMarkKeyOf(project({ subjectMaskPng: 'data:image/png;base64,OTHER' }))).not.toBe(key)
    expect(subjectMarkKeyOf(project({ crop: { left: 1, top: 0, size: 20 } }))).not.toBe(key)
    expect(subjectMarkKeyOf(project({ portraitPrep: { ...defaultPortraitPrep, enabled: true, markSubjectImportant: false } }))).toBe('')
    expect(subjectMarkKeyOf(project({ portraitPrep: defaultPortraitPrep }))).toBe('')
  })

  it('adopts the saved marks of projects without a recorded key and leaves recorded keys alone', () => {
    const legacy = project()
    delete legacy.subjectMarkKey
    expect(adoptSubjectMark(legacy).subjectMarkKey).toBe(subjectMarkKeyOf(legacy))
    const recorded = project({ subjectMarkKey: 'older' })
    expect(adoptSubjectMark(recorded)).toBe(recorded)
  })

  it('starts new projects without an automatic mark', () => {
    expect(createProject('Cat', 'data:image/png;base64,', crop, 'data:image/png;base64,').subjectMarkKey).toBe('')
  })
})
