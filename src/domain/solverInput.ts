import { hexToLinearRgb } from '../engine/color.ts'
import type { SolveRequest } from '../engine/solveRequest.ts'
import type { ResumeLines } from '../engine/solver.ts'
import { applyAdjustments, neutralAdjustments } from './imageAdjustments.ts'
import { effectiveWeights } from './imageInput.ts'
import { projectChromaWeight, projectEngine } from './project.ts'
import type { Project } from './project.ts'

export const solverTarget = (croppedTarget: Float32Array, project: Pick<Project, 'adjustments'>): Float32Array =>
  applyAdjustments(croppedTarget, project.adjustments ?? neutralAdjustments)

export const solverWeights = (weights: Float32Array, project: Pick<Project, 'focusMode'>): Float32Array =>
  effectiveWeights(weights, project.focusMode === true)

export const solveRequestFor = (project: Project, target: Float32Array, weights: Float32Array, resumeFrom?: ResumeLines): SolveRequest => {
  const chromaWeight = projectChromaWeight(project)
  return projectEngine(project) === 'classic'
    ? {
        engine: 'classic',
        input: {
          frame: project.frame,
          target,
          targetResolution: project.frame.simResolution,
          weights,
          totalBudgetMeters: project.totalBudgetMeters,
          ...(resumeFrom === undefined ? {} : { resumeFrom }),
        },
      }
    : {
        engine: 'layered',
        input: {
          frame: project.frame,
          layerColors: project.threads.map((thread) => hexToLinearRgb(thread.hex)),
          background: hexToLinearRgb(project.background),
          target,
          weights,
          metric: project.metric,
          ...(chromaWeight === undefined ? {} : { chromaWeight }),
          totalBudgetMeters: project.totalBudgetMeters,
          layerBudgetMeters: project.threads.map((_, layer) => project.layerBudgetMeters[layer]),
          ...(resumeFrom === undefined ? {} : { resumeFrom }),
        },
      }
}
