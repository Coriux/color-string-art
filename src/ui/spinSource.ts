import type { FrameConfig, Thread } from '../engine/types.ts'
import type { PinNumbering } from '../domain/pinNumbering.ts'
import { isResultCurrent } from '../domain/project.ts'
import type { Project, ProjectResult } from '../domain/project.ts'

export interface SpinSource {
  projectId: string
  result: ProjectResult
  threads: Thread[]
  frame: FrameConfig
  numbering: PinNumbering
  threadsMayDiffer: boolean
}

export const currentSpinSource = (project: Project): SpinSource | undefined =>
  project.result !== undefined && isResultCurrent(project)
    ? {
        projectId: project.id,
        result: project.result,
        threads: project.threads,
        frame: project.frame,
        numbering: project.numbering,
        threadsMayDiffer: false,
      }
    : undefined

export const archivedSpinSource = (project: Project, sequencesHash: string): SpinSource | undefined => {
  const archived = project.archivedResults[sequencesHash]
  return archived === undefined
    ? undefined
    : {
        projectId: project.id,
        result: archived.result,
        threads: archived.threads,
        frame: archived.frame,
        numbering: project.numbering,
        threadsMayDiffer: archived.threadsMayDiffer === true,
      }
}
