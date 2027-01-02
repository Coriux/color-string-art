import { describe, expect, it } from 'vitest'
import {
  applyBrush,
  circleWeights,
  cropToTarget,
  fitWithin,
  flattenOnWhite,
  effectiveWeights,
  grayToWeights,
  weightsToGray,
  withSubjectImportance,
} from '../../src/domain/imageInput.ts'

describe('flattenOnWhite', () => {
  it('transparent pixel becomes white', () => {
    const result = flattenOnWhite(new Uint8ClampedArray([10, 20, 30, 0]))
    expect(Array.from(result)).toEqual([255, 255, 255, 255])
  })

  it('opaque pixel stays unchanged', () => {
    const result = flattenOnWhite(new Uint8ClampedArray([10, 20, 30, 255]))
    expect(Array.from(result)).toEqual([10, 20, 30, 255])
  })

  it('half transparent black becomes mid gray and input is not mutated', () => {
    const input = new Uint8ClampedArray([0, 0, 0, 128])
    const result = flattenOnWhite(input)
    expect(Array.from(result)).toEqual([127, 127, 127, 255])
    expect(Array.from(input)).toEqual([0, 0, 0, 128])
  })
})

describe('fitWithin', () => {
  it('12 MP fits within 2048', () => {
    expect(fitWithin(4032, 3024, 2048)).toEqual({ width: 2048, height: 1536 })
  })

  it('portrait photo is limited on the height', () => {
    expect(fitWithin(3024, 4032, 2048)).toEqual({ width: 1536, height: 2048 })
  })

  it('never upscales', () => {
    expect(fitWithin(800, 600, 2048)).toEqual({ width: 800, height: 600 })
  })
})

describe('cropToTarget', () => {
  it('crop of uniform red yields uniform linear red', () => {
    const width = 16
    const height = 12
    const rgba = new Uint8ClampedArray(width * height * 4)
    for (let index = 0; index < width * height; index++) {
      rgba.set([255, 0, 0, 255], index * 4)
    }
    const target = cropToTarget(rgba, width, height, { left: 2, top: 0, size: 12 }, 5)
    expect(target.length).toBe(5 * 5 * 3)
    for (let index = 0; index < 25; index++) {
      expect(target[index * 3]).toBeCloseTo(1, 5)
      expect(target[index * 3 + 1]).toBeCloseTo(0, 5)
      expect(target[index * 3 + 2]).toBeCloseTo(0, 5)
    }
  })

  it('averages in linear space', () => {
    const rgba = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255])
    const target = cropToTarget(rgba, 2, 1, { left: 0, top: 0, size: 1 }, 1)
    expect(target[0]).toBeCloseTo(0, 5)
    const wide = cropToTarget(
      new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255]),
      2,
      2,
      { left: 0, top: 0, size: 2 },
      1,
    )
    expect(wide[0]).toBeCloseTo(0.5, 5)
  })

  it('samples the correct region', () => {
    const rgba = new Uint8ClampedArray(4 * 2 * 4)
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 4; x++) {
        rgba.set(x < 2 ? [0, 0, 0, 255] : [255, 255, 255, 255], (y * 4 + x) * 4)
      }
    }
    const target = cropToTarget(rgba, 4, 2, { left: 2, top: 0, size: 2 }, 2)
    for (let index = 0; index < 12; index++) expect(target[index]).toBeCloseTo(1, 5)
  })
})

describe('circleWeights', () => {
  it('is 1 inside the circle and 0 in the corners', () => {
    const resolution = 21
    const weights = circleWeights(resolution)
    expect(weights.length).toBe(resolution * resolution)
    expect(weights[10 * resolution + 10]).toBe(1)
    expect(weights[0]).toBe(0)
    expect(weights[resolution * resolution - 1]).toBe(0)
  })
})

describe('applyBrush', () => {
  it('sets the value inside the brush and circle', () => {
    const resolution = 21
    const weights = circleWeights(resolution)
    applyBrush(weights, resolution, 10, 10, 3, 4)
    expect(weights[10 * resolution + 10]).toBe(4)
    expect(weights[10 * resolution + 12]).toBe(4)
    expect(weights[10 * resolution + 15]).toBe(1)
  })

  it('brush never writes outside circle', () => {
    const resolution = 21
    const weights = circleWeights(resolution)
    const before = circleWeights(resolution)
    applyBrush(weights, resolution, 0, 0, 30, 4)
    for (let index = 0; index < weights.length; index++) {
      if (before[index] === 0) expect(weights[index]).toBe(0)
      else expect(weights[index]).toBe(4)
    }
  })

  it('eraser restores 1 and unimportant sets 0.25', () => {
    const resolution = 11
    const weights = circleWeights(resolution)
    applyBrush(weights, resolution, 5, 5, 2, 0.25)
    expect(weights[5 * resolution + 5]).toBe(0.25)
    applyBrush(weights, resolution, 5, 5, 2, 1)
    expect(weights[5 * resolution + 5]).toBe(1)
  })
})

describe('weight gray conversion', () => {
  it('round trips the brush values', () => {
    const weights = new Float32Array([0, 0.25, 1, 4])
    expect(Array.from(weightsToGray(weights))).toEqual([0, 16, 64, 255])
    const back = grayToWeights(weightsToGray(weights))
    expect(back[0]).toBe(0)
    expect(back[1]).toBeCloseTo(0.25, 1)
    expect(back[2]).toBeCloseTo(1, 1)
    expect(back[3]).toBeCloseTo(4, 5)
  })
})

describe('weights decoded from the stored PNG', () => {
  it('snap back to the exact brush values', () => {
    const back = grayToWeights(weightsToGray(new Float32Array([0, 0.25, 1, 4])))
    expect(Array.from(back)).toEqual([0, 0.25, 1, 4])
  })
})

describe('effectiveWeights', () => {
  const weights = new Float32Array([0, 1, 4, 0.25, 1])

  it('returns the weights unchanged when focus mode is off', () => {
    expect(Array.from(effectiveWeights(weights, false))).toEqual([0, 1, 4, 0.25, 1])
  })

  it('turns every normal pixel into unimportant in focus mode and keeps the rest', () => {
    expect(Array.from(effectiveWeights(weights, true))).toEqual([0, 0.25, 4, 0.25, 0.25])
  })

  it('does not mutate the input', () => {
    effectiveWeights(weights, true)
    expect(Array.from(weights)).toEqual([0, 1, 4, 0.25, 1])
  })

  it('keeps the area outside the circle at zero', () => {
    const resolution = 9
    const focused = effectiveWeights(circleWeights(resolution), true)
    expect(focused[0]).toBe(0)
    expect(focused[4 * resolution + 4]).toBe(0.25)
  })
})

describe('withSubjectImportance', () => {
  const resolution = 40
  const discCoverage = (radius: number): Float32Array =>
    Float32Array.from({ length: resolution * resolution }, (_, index) =>
      Math.hypot((index % resolution) - 20, Math.floor(index / resolution) - 20) <= radius ? 1 : 0,
    )

  it('marks the subject and a thin seam around it as important', () => {
    const weights = withSubjectImportance(circleWeights(resolution), discCoverage(8), resolution, true)
    expect(weights[20 * resolution + 20]).toBe(4)
    expect(weights[20 * resolution + 28]).toBe(4)
    expect(weights[20 * resolution + 29]).toBe(4)
    expect(weights[20 * resolution + 34]).toBe(1)
    expect(weights[0]).toBe(0)
  })

  it('keeps excluded pixels excluded and does not mutate the input', () => {
    const painted = circleWeights(resolution)
    painted[20 * resolution + 20] = 0
    const weights = withSubjectImportance(painted, discCoverage(8), resolution, true)
    expect(weights[20 * resolution + 20]).toBe(0)
    expect(painted[20 * resolution + 21]).toBe(1)
  })

  it('switching off resets the subject to normal and keeps important strokes elsewhere', () => {
    const marked = withSubjectImportance(circleWeights(resolution), discCoverage(8), resolution, true)
    marked[20 * resolution + 35] = 4
    const weights = withSubjectImportance(marked, discCoverage(8), resolution, false)
    expect(weights[20 * resolution + 20]).toBe(1)
    expect(weights[20 * resolution + 35]).toBe(4)
  })
})
