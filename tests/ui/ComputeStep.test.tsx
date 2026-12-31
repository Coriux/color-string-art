// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ComputeStep } from '../../src/ui/ComputeStep.tsx'
import { createProject } from '../../src/ui/projectFile.ts'
import { hashSequences, withNewResult } from '../../src/domain/project.ts'
import type { Project } from '../../src/domain/project.ts'
import type { SolveResult } from '../../src/engine/solver.ts'

const startSolve = vi.hoisted(() => vi.fn())

vi.mock('../../src/worker/solverClient.ts', () => ({
  startSolve,
  SolveCancelledError: class SolveCancelledError extends Error {},
}))

const sequences = [{ start: { pin: 0, direction: 'cw' as const }, steps: [{ pin: 30, direction: 'cw' as const }] }]

const buildProject = (withProgress: boolean): Project => {
  const base: Project = {
    ...createProject('Test', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,'),
    threads: [{ id: 'a', name: 'Red', hex: '#ff0000' }],
  }
  const solved = withNewResult(base, { sequences, linesPerLayer: [1], metersPerLayer: [1], meanCoverage: 0.5, lineOrder: [0], stoppedBecause: 'noGain' })
  return withProgress
    ? { ...solved, progressBySequencesHash: { [hashSequences(sequences)]: { position: 1, bookmarks: [], blockSize: 1, tempoMs: 800 } } }
    : solved
}

let finishSolve: (result: SolveResult) => void = () => {}

beforeEach(() => {
  startSolve.mockImplementation(() => ({
    result: new Promise<SolveResult>((resolve) => {
      finishSolve = resolve
    }),
    cancel: vi.fn(),
  }))
})

afterEach(() => {
  cleanup()
  startSolve.mockReset()
  vi.restoreAllMocks()
})

const renderStep = (project: Project, onRunningChange = vi.fn()) =>
  render(
    <ComputeStep
      project={project}
      target={new Float32Array(0)}
      weights={new Float32Array(0)}
      onProjectChange={vi.fn()}
      onRunningChange={onRunningChange}
    />,
  )

describe('ComputeStep', () => {
  it('asks with the archive wording before recomputing a partly strung sequence and stops on cancel', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderStep(buildProject(true))
    fireEvent.click(screen.getByRole('button', { name: 'Recompute' }))
    expect(confirm).toHaveBeenCalledWith(
      'This sequence already has stringing progress. Recomputing creates a new sequence; the current one is archived with its progress and stays selectable in String mode. Continue?',
    )
    expect(startSolve).not.toHaveBeenCalled()
  })

  it('recomputes without asking when there is no spin progress', () => {
    const confirm = vi.spyOn(window, 'confirm')
    renderStep(buildProject(false))
    fireEvent.click(screen.getByRole('button', { name: 'Recompute' }))
    expect(confirm).not.toHaveBeenCalled()
    expect(startSolve).toHaveBeenCalledTimes(1)
  })

  it('reports running state while a solve runs', async () => {
    const onRunningChange = vi.fn()
    renderStep(buildProject(false), onRunningChange)
    fireEvent.click(screen.getByRole('button', { name: 'Recompute' }))
    expect(onRunningChange).toHaveBeenLastCalledWith(true)
    await act(async () => finishSolve({ sequences, linesPerLayer: [1], metersPerLayer: [1], meanCoverage: 0.5, lineOrder: [0], stoppedBecause: 'noGain' }))
    expect(onRunningChange).toHaveBeenLastCalledWith(false)
  })

  it('shows a non-blocking hint when crop, mask, metric or budgets changed after computing', () => {
    const project = buildProject(false)
    const { unmount } = renderStep(project)
    expect(screen.queryByText(/changed since this result was computed/)).toBeNull()
    unmount()
    renderStep({ ...project, metric: 'oklab' })
    expect(screen.getByText('Crop, adjustments, mask, focus mode, metric or budgets changed since this result was computed – recompute to apply.')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Recompute' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('does not stay locked and shows the error when starting the solver throws synchronously', async () => {
    startSolve.mockImplementation(() => {
      throw new Error('Worker creation failed')
    })
    const onRunningChange = vi.fn()
    renderStep(buildProject(false), onRunningChange)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Recompute' })))
    expect(screen.getByRole('alert').textContent).toBe('Worker creation failed')
    expect(onRunningChange).toHaveBeenLastCalledWith(false)
    expect((screen.getByRole('button', { name: 'Recompute' }) as HTMLButtonElement).disabled).toBe(false)
  })
})
