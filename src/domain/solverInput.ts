import { applyAdjustments, neutralAdjustments } from './imageAdjustments.ts'
import { effectiveWeights } from './imageInput.ts'
import type { Project } from './project.ts'

export const solverTarget = (croppedTarget: Float32Array, project: Pick<Project, 'adjustments'>): Float32Array =>
  applyAdjustments(croppedTarget, project.adjustments ?? neutralAdjustments)

export const solverWeights = (weights: Float32Array, project: Pick<Project, 'focusMode'>): Float32Array =>
  effectiveWeights(weights, project.focusMode === true)
