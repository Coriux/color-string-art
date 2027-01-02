// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ComputeStep } from '../../src/ui/ComputeStep.tsx'
import { createProject } from '../../src/ui/projectFile.ts'
import { activeLines, hashSequences, withEngine, withNewResult, withThreadLength } from '../../src/domain/project.ts'
import type { Project } from '../../src/domain/project.ts'
import type { SolveResult } from '../../src/engine/solver.ts'
import type { LayerSequence } from '../../src/engine/types.ts'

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

  it('names the line limit as the stop reason', async () => {
    renderStep(buildProject(false))
    fireEvent.click(screen.getByRole('button', { name: 'Recompute' }))
    await act(async () => finishSolve({ sequences, linesPerLayer: [1], metersPerLayer: [1], meanCoverage: 0.5, lineOrder: [0], stoppedBecause: 'lineLimit' }))
    expect(screen.getByText('Line limit reached')).toBeTruthy()
  })

  it('shows a non-blocking hint when crop, mask, metric or budgets changed after computing', () => {
    const project = buildProject(false)
    const { unmount } = renderStep(project)
    expect(screen.queryByText(/changed since this result was computed/)).toBeNull()
    unmount()
    renderStep({ ...project, metric: 'linearRgb' })
    expect(screen.getByText('Crop, adjustments, vivid colors, mask, focus mode, metric or budgets changed since this result was computed – recompute to apply.')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Recompute' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('starts vivid color projects with the stronger color weight and asks for a recompute after toggling', () => {
    renderStep({ ...buildProject(false), vividColors: true })
    expect(screen.getByText(/vivid colors.*changed since this result was computed/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Recompute' }))
    expect(startSolve.mock.calls[0][0]).toMatchObject({ engine: 'layered', input: { chromaWeight: 15 } })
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

  it('starts with a hint instead of a budget field and keeps the limits in a collapsed Advanced section', () => {
    const base = buildProject(false)
    const { container } = renderStep({ ...base, result: undefined })
    expect(screen.getByText(/Afterwards you can shorten the thread without recomputing/)).toBeTruthy()
    const advanced = container.querySelector('details.advanced-section') as HTMLDetailsElement
    expect(advanced.open).toBe(false)
    expect(advanced.querySelector('summary')?.textContent).toBe('Advanced')
    const maximum = screen.getByLabelText('Thread target (m)') as HTMLInputElement
    expect(screen.getByText(/^Computes up to the thread target/)).toBeTruthy()
    expect(advanced.contains(screen.getByText(/^The computation lays about this much thread/))).toBe(true)
    expect(advanced.contains(maximum)).toBe(true)
    expect(maximum.value).toBe('2000')
    expect(advanced.contains(screen.getByLabelText('Maximum Red (m, optional)'))).toBe(true)
  })

  it('offers color matching in plain language and stores the metric values', () => {
    const onProjectChange = vi.fn()
    const project = buildProject(false)
    render(<ComputeStep project={project} target={new Float32Array(0)} weights={new Float32Array(0)} onProjectChange={onProjectChange} onRunningChange={vi.fn()} />)
    const select = screen.getByLabelText('Color matching') as HTMLSelectElement
    expect(Array.from(select.options).map((option) => [option.value, option.textContent])).toEqual([
      ['oklab', 'Perceptual (recommended)'],
      ['linearRgb', 'Physical light mixing'],
    ])
    expect(screen.getByText(/^Perceptual compares colors/)).toBeTruthy()
    expect(screen.getByText(/^Physical light mixing blends thread colors/)).toBeTruthy()
    fireEvent.change(select, { target: { value: 'linearRgb' } })
    expect(onProjectChange).toHaveBeenLastCalledWith(expect.objectContaining({ metric: 'linearRgb' }))
  })
})

describe('ComputeStep in classic mode', () => {
  const classicProject = () => ({ ...withEngine(buildProject(false), 'classic'), result: undefined })

  it('starts the classic solver with the thread target', () => {
    const project = classicProject()
    renderStep(project)
    fireEvent.click(screen.getByRole('button', { name: 'Start computation' }))
    expect(startSolve.mock.calls[0][0]).toMatchObject({ engine: 'classic', input: { frame: project.frame, totalBudgetMeters: 2000 } })
  })

  it('starts the layered solver for color projects', () => {
    renderStep({ ...buildProject(false), result: undefined })
    fireEvent.click(screen.getByRole('button', { name: 'Start computation' }))
    expect(startSolve.mock.calls[0][0]).toMatchObject({ engine: 'layered', input: { metric: 'oklab', totalBudgetMeters: 2000 } })
  })

  it('names the classic mode in the summary and hides color matching and color budgets', () => {
    renderStep(classicProject())
    expect(screen.getByText('Mode: Classic black & white')).toBeTruthy()
    expect(screen.queryByLabelText('Color matching')).toBeNull()
    expect(screen.queryByLabelText('Maximum Black (m, optional)')).toBeNull()
    expect(screen.getByLabelText('Thread target (m)')).toBeTruthy()
    expect(screen.getByText(/^The classic algorithm always lays the full thread target/)).toBeTruthy()
  })

  it('asks for a recompute after switching the mode', () => {
    const solved = withNewResult({ ...buildProject(false), threads: [{ id: 'schwarz', name: 'Black', hex: '#151515' }] }, { sequences, linesPerLayer: [1], metersPerLayer: [1], meanCoverage: 0.5, lineOrder: [0], stoppedBecause: 'budget' })
    renderStep(withEngine(solved, 'classic'))
    expect(screen.getByText('Colors, background, mode or rim changed – please recompute.')).toBeTruthy()
  })

  it('names the layered mode for color projects', () => {
    renderStep(buildProject(false))
    expect(screen.getByText('Mode: Color (layered)')).toBeTruthy()
  })
})

describe('ComputeStep thread length', () => {
  const lineCount = 40
  const longSequences: LayerSequence[] = [
    {
      start: { pin: 0, direction: 'cw' },
      steps: Array.from({ length: lineCount }, (_, index) => ({ pin: (index * 97 + 120) % 288, direction: index % 2 === 0 ? ('cw' as const) : ('ccw' as const) })),
    },
  ]
  const fullSolve: SolveResult = {
    sequences: longSequences,
    linesPerLayer: [lineCount],
    metersPerLayer: [20],
    meanCoverage: 0.2,
    lineOrder: new Array<number>(lineCount).fill(0),
    stoppedBecause: 'budget',
  }
  const base = buildProject(false)
  const resolution = base.frame.simResolution
  const weights = new Float32Array(resolution * resolution).fill(1)
  const solvedProject = (): Project => withNewResult({ ...base, result: undefined }, fullSolve)

  const renderLength = (project: Project, onProjectChange = vi.fn()) => {
    render(
      <ComputeStep project={project} target={new Float32Array(0)} weights={weights} onProjectChange={onProjectChange} onRunningChange={vi.fn()} />,
    )
    return onProjectChange
  }
  const slider = () => screen.getByLabelText('Thread length') as HTMLInputElement
  const totalLinesCell = () => screen.getByRole('row', { name: /^Total/ }).querySelectorAll('th')[1].textContent

  it('shows a slider up to the computed length and previews a shorter thread live', () => {
    const project = solvedProject()
    const onProjectChange = renderLength(project)
    const fullMeters = project.result!.fullMeters!
    expect(Number(slider().max)).toBe(Math.ceil(fullMeters / 10) * 10)
    expect(Number(slider().step)).toBe(10)
    expect(totalLinesCell()).toBe(String(lineCount))
    expect((screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Reset to full length' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(slider(), { target: { value: '10' } })
    const previewLines = Number(totalLinesCell())
    expect(previewLines).toBeGreaterThan(0)
    expect(previewLines).toBeLessThan(lineCount)
    expect(screen.getByText('Preview – apply to use this length for stringing.')).toBeTruthy()
    expect(onProjectChange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    const applied = onProjectChange.mock.calls[0][0] as Project
    expect(applied.result!.linesPerLayer).toEqual([previewLines])
    expect(applied.result!.fullSequences).toEqual(longSequences)
    expect(applied.result!.sequencesHash).toBe(hashSequences(applied.result!.sequences))
  })

  it('discards the preview with Reset to full length without changing the project', () => {
    const onProjectChange = renderLength(solvedProject())
    fireEvent.change(slider(), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reset to full length' }))
    expect(totalLinesCell()).toBe(String(lineCount))
    expect(onProjectChange).not.toHaveBeenCalled()
  })

  it('restores the full length of a shortened result', () => {
    const shortened = withThreadLength(solvedProject(), 10, weights)
    const onProjectChange = renderLength(shortened)
    expect(Number(totalLinesCell())).toBeLessThan(lineCount)
    fireEvent.click(screen.getByRole('button', { name: 'Reset to full length' }))
    const restored = onProjectChange.mock.calls[0][0] as Project
    expect(restored.result!.sequences).toEqual(longSequences)
    expect(restored.result!.sequencesHash).toBe(hashSequences(longSequences))
  })

  it('asks with the archive wording before shortening a partly strung sequence', () => {
    const solved = solvedProject()
    const withProgress = {
      ...solved,
      progressBySequencesHash: { [solved.result!.sequencesHash]: { position: 3, bookmarks: [], blockSize: 1, tempoMs: 800 } },
    }
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const onProjectChange = renderLength(withProgress)
    fireEvent.change(slider(), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(confirm).toHaveBeenCalledWith(
      'This sequence already has stringing progress. Changing the thread length creates a new sequence; the current one is archived with its progress and stays selectable in String mode. Continue?',
    )
    expect(onProjectChange).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    const applied = onProjectChange.mock.calls[0][0] as Project
    expect(applied.archivedResults[solved.result!.sequencesHash]).toBeDefined()
  })

  it('asks older results to be recomputed once instead of showing the slider', () => {
    const { fullSequences: _full, lineOrder: _order, fullMeters: _meters, ...legacyResult } = solvedProject().result!
    renderLength({ ...solvedProject(), result: legacyResult })
    expect(screen.queryByLabelText('Thread length')).toBeNull()
    expect(screen.getByText('Recompute once to change the thread length afterwards without a new computation.')).toBeTruthy()
  })
})

describe('ComputeStep adding thread', () => {
  const lineCount = 30
  const solvedSequences: LayerSequence[] = [
    { start: { pin: 0, direction: 'cw' }, steps: Array.from({ length: lineCount }, (_, index) => ({ pin: (index * 97 + 120) % 288, direction: 'cw' as const })) },
  ]
  const solveResult: SolveResult = {
    sequences: solvedSequences,
    linesPerLayer: [lineCount],
    metersPerLayer: [1999.6],
    meanCoverage: 0.2,
    lineOrder: new Array<number>(lineCount).fill(0),
    stoppedBecause: 'budget',
  }
  const base = buildProject(false)
  const weights = new Float32Array(base.frame.simResolution ** 2).fill(1)
  const solvedProject = (): Project => {
    const solved = withNewResult({ ...base, result: undefined }, solveResult)
    return { ...solved, result: { ...solved.result!, metersPerLayer: [1999.6] } }
  }
  const renderAdd = (project: Project, onProjectChange = vi.fn()) => ({
    onProjectChange,
    ...render(<ComputeStep project={project} target={new Float32Array(0)} weights={weights} onProjectChange={onProjectChange} onRunningChange={vi.fn()} />),
  })

  it('offers +250 m, +500 m and +1 km', () => {
    renderAdd(solvedProject())
    const select = screen.getByLabelText('Extra thread') as HTMLSelectElement
    expect(Array.from(select.options).map((option) => [option.value, option.textContent])).toEqual([
      ['250', '+250 m'],
      ['500', '+500 m'],
      ['1000', '+1 km'],
    ])
    expect(select.value).toBe('500')
    expect(screen.getByRole('button', { name: 'Add thread' })).toBeTruthy()
  })

  it('continues the solver from the current lines up to the longer target and stores the new target', async () => {
    const project = solvedProject()
    const { onProjectChange, rerender } = renderAdd(project)
    fireEvent.change(screen.getByLabelText('Extra thread'), { target: { value: '1000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add thread' }))
    expect(startSolve.mock.calls[0][0]).toMatchObject({ engine: 'layered', input: { totalBudgetMeters: 3000, resumeFrom: activeLines(project.result!) } })
    const longer = { ...solveResult, linesPerLayer: [lineCount + 1], sequences: [{ ...solvedSequences[0], steps: [...solvedSequences[0].steps, { pin: 5, direction: 'cw' as const }] }], lineOrder: new Array<number>(lineCount + 1).fill(0) }
    await act(async () => finishSolve(longer))
    const extended = onProjectChange.mock.lastCall?.[0] as Project
    expect(extended.totalBudgetMeters).toBe(3000)
    expect(extended.result!.linesPerLayer).toEqual([lineCount + 1])
    rerender(<ComputeStep project={extended} target={new Float32Array(0)} weights={weights} onProjectChange={onProjectChange} onRunningChange={vi.fn()} />)
    expect((screen.getByLabelText('Thread target (m)') as HTMLInputElement).value).toBe('3000')
  })

  it('asks with the archive wording before extending a partly strung sequence', () => {
    const solved = solvedProject()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderAdd({ ...solved, progressBySequencesHash: { [solved.result!.sequencesHash]: { position: 2, bookmarks: [], blockSize: 1, tempoMs: 800 } } })
    fireEvent.click(screen.getByRole('button', { name: 'Add thread' }))
    expect(confirm).toHaveBeenCalledWith(
      'This sequence already has stringing progress. Adding thread creates a new sequence; the current one is archived with its progress and stays selectable in String mode. Continue?',
    )
    expect(startSolve).not.toHaveBeenCalled()
  })

  it('needs a recompute instead when inputs changed since computing', () => {
    renderAdd({ ...solvedProject(), metric: 'linearRgb' })
    expect((screen.getByRole('button', { name: 'Add thread' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('is not offered for older results without the full solve', () => {
    const { fullSequences: _full, lineOrder: _order, fullMeters: _meters, ...legacyResult } = solvedProject().result!
    renderAdd({ ...solvedProject(), result: legacyResult })
    expect(screen.queryByRole('button', { name: 'Add thread' })).toBeNull()
  })
})
