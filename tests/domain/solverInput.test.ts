import { describe, expect, it } from 'vitest'
import { solverTarget, solverWeights } from '../../src/domain/solverInput.ts'
import { neutralAdjustments } from '../../src/domain/imageAdjustments.ts'
import { srgbToLinear } from '../../src/engine/color.ts'
import type { Project } from '../../src/domain/project.ts'

const baseProject = {} as Project
const lightGray = srgbToLinear(0.9)
const croppedTarget = new Float32Array([lightGray, lightGray, lightGray])
const weights = new Float32Array([0, 1, 4])

describe('solverTarget', () => {
  it('passes the cropped target through for projects without adjustments', () => {
    expect(Array.from(solverTarget(croppedTarget, baseProject))).toEqual(Array.from(croppedTarget))
  })

  it('applies enabled adjustments', () => {
    const adjusted = solverTarget(croppedTarget, { ...baseProject, adjustments: { ...neutralAdjustments, enabled: true, whitePoint: 90 } })
    expect(adjusted[0]).toBeCloseTo(1, 5)
  })

  it('ignores disabled adjustments', () => {
    const adjusted = solverTarget(croppedTarget, { ...baseProject, adjustments: { ...neutralAdjustments, whitePoint: 90 } })
    expect(Array.from(adjusted)).toEqual(Array.from(croppedTarget))
  })
})

describe('solverWeights', () => {
  it('uses the painted weights without focus mode', () => {
    expect(Array.from(solverWeights(weights, baseProject))).toEqual([0, 1, 4])
  })

  it('turns normal weights into unimportant in focus mode', () => {
    expect(Array.from(solverWeights(weights, { ...baseProject, focusMode: true }))).toEqual([0, 0.25, 4])
  })
})
