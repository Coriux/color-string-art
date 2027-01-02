import { describe, expect, it } from 'vitest'
import { solveRequestFor, solverTarget, solverWeights } from '../../src/domain/solverInput.ts'
import { withEngine } from '../../src/domain/project.ts'
import { createProject } from '../../src/ui/projectFile.ts'
import { hexToLinearRgb } from '../../src/engine/color.ts'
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

describe('solveRequestFor', () => {
  const project = {
    ...createProject('Test', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,'),
    threads: [
      { id: 'a', name: 'Red', hex: '#ff0000' },
      { id: 'b', name: 'Navy', hex: '#1B2A6B' },
    ],
    layerBudgetMeters: [undefined, 300],
    metric: 'linearRgb' as const,
    totalBudgetMeters: 1500,
  }
  const target = new Float32Array(3)
  const solverWeightsInput = new Float32Array(1)

  it('builds a layered request from the palette, metric and budgets', () => {
    expect(solveRequestFor(project, target, solverWeightsInput)).toEqual({
      engine: 'layered',
      input: {
        frame: project.frame,
        layerColors: project.threads.map((thread) => hexToLinearRgb(thread.hex)),
        background: hexToLinearRgb(project.background),
        target,
        weights: solverWeightsInput,
        metric: 'linearRgb',
        totalBudgetMeters: 1500,
        layerBudgetMeters: [undefined, 300],
      },
    })
  })

  it('builds a classic request with the frame, target and thread target only', () => {
    const classic = withEngine(project, 'classic')
    expect(solveRequestFor(classic, target, solverWeightsInput)).toEqual({
      engine: 'classic',
      input: { frame: project.frame, target, targetResolution: project.frame.simResolution, weights: solverWeightsInput, totalBudgetMeters: 1500 },
    })
  })
})

describe('solveRequestFor with vivid colors', () => {
  const resumeFrom = { sequences: [{ start: { pin: 1, direction: 'cw' as const }, steps: [] }], lineOrder: [] }
  const vivid = {
    ...createProject('Test', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,'),
    threads: [{ id: 'a', name: 'Red', hex: '#ff0000' }],
    vividColors: true,
  }

  it('passes color weight 15 to new and resumed layered runs', () => {
    expect(solveRequestFor(vivid, new Float32Array(3), new Float32Array(1)).input).toHaveProperty('chromaWeight', 15)
    expect(solveRequestFor(vivid, new Float32Array(3), new Float32Array(1), resumeFrom).input).toMatchObject({ chromaWeight: 15, resumeFrom })
  })

  it('leaves the color weight out when vivid colors are off or the mode is classic', () => {
    expect(solveRequestFor({ ...vivid, vividColors: false }, new Float32Array(3), new Float32Array(1)).input).not.toHaveProperty('chromaWeight')
    expect(solveRequestFor(withEngine(vivid, 'classic'), new Float32Array(3), new Float32Array(1)).input).not.toHaveProperty('chromaWeight')
  })
})

describe('solveRequestFor with resume lines', () => {
  const resumeFrom = { sequences: [{ start: { pin: 1, direction: 'cw' as const }, steps: [] }], lineOrder: [] }
  const project = createProject('Test', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,')

  it('passes resume lines to the classic request', () => {
    const request = solveRequestFor(withEngine(project, 'classic'), new Float32Array(3), new Float32Array(1), resumeFrom)
    expect(request.input.resumeFrom).toBe(resumeFrom)
  })

  it('passes resume lines to the layered request', () => {
    const request = solveRequestFor({ ...project, threads: [{ id: 'a', name: 'Red', hex: '#ff0000' }] }, new Float32Array(3), new Float32Array(1), resumeFrom)
    expect(request.input.resumeFrom).toBe(resumeFrom)
  })
})
