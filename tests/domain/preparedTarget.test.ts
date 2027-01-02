import { describe, expect, it } from 'vitest'
import { createTargetPreparer, prepareTarget, prepWorkSize } from '../../src/domain/preparedTarget.ts'
import { defaultPortraitPrep } from '../../src/domain/portraitPrep.ts'
import { srgbToLinear } from '../../src/engine/color.ts'

const width = 300
const height = 200
const rgba = Uint8ClampedArray.from({ length: width * height * 4 }, (_, index) => (index % 4 === 3 ? 255 : 200))
const mask = {
  width: 150,
  height: 100,
  values: Uint8ClampedArray.from({ length: 150 * 100 }, (_, index) => (index % 150 < 60 ? 255 : 0)),
}

describe('prepWorkSize', () => {
  it('works at the crop size between the simulation resolution and 1000 pixels', () => {
    expect(prepWorkSize(2000, 400)).toBe(1000)
    expect(prepWorkSize(612.4, 400)).toBe(612)
    expect(prepWorkSize(150, 400)).toBe(400)
  })
})

describe('prepareTarget', () => {
  it('returns a linear target with the gray background and the subject coverage on the crop grid', () => {
    const resolution = 40
    const prepared = prepareTarget({
      image: { width, height, rgba },
      mask,
      crop: { left: 50, top: 0, size: 200 },
      resolution,
      settings: { ...defaultPortraitPrep, enabled: true, backgroundGray: 108 },
    })
    expect(prepared.target.length).toBe(resolution * resolution * 3)
    expect(prepared.coverage.length).toBe(resolution * resolution)
    const backgroundPixel = 20 * resolution + 35
    expect(prepared.target[backgroundPixel * 3]).toBeCloseTo(srgbToLinear(108 / 255), 3)
    expect(prepared.coverage[backgroundPixel]).toBe(0)
    expect(prepared.coverage[20 * resolution + 2]).toBeCloseTo(1)
  })
})

describe('createTargetPreparer', () => {
  const request = {
    sourceKey: 'a',
    image: { width, height, rgba },
    mask,
    crop: { left: 50, top: 0, size: 200 },
    resolution: 24,
    settings: { ...defaultPortraitPrep, enabled: true },
  }

  it('gives the same target as a fresh preparation when only the look changes', () => {
    const preparer = createTargetPreparer()
    preparer.prepare(request)
    const lighter = { ...request, settings: { ...request.settings, backgroundGray: 160, outlineStrength: 10 } }
    expect(Array.from(preparer.prepare(lighter).target)).toEqual(Array.from(prepareTarget(lighter).target))
  })

  it('starts over when the source, the crop or the smoothing changes', () => {
    const preparer = createTargetPreparer()
    preparer.prepare(request)
    const otherMask = { width: 150, height: 100, values: new Uint8ClampedArray(150 * 100).fill(255) }
    const changes = [
      { ...request, sourceKey: 'b', mask: otherMask },
      { ...request, crop: { left: 60, top: 0, size: 180 } },
      { ...request, settings: { ...request.settings, smoothing: 'off' as const } },
    ]
    for (const changed of changes) expect(Array.from(preparer.prepare(changed).target)).toEqual(Array.from(prepareTarget(changed).target))
  })
})
