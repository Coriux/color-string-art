// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { SpinPanel } from '../../src/ui/SpinPanel.tsx'
import { createProject } from '../../src/ui/projectFile.ts'
import { hashSequences, withNewResult } from '../../src/domain/project.ts'
import type { Project } from '../../src/domain/project.ts'
import type { LayerSequence } from '../../src/engine/types.ts'

const buildSequences = (offset: number): LayerSequence[] => [
  {
    start: { pin: 0, direction: 'cw' },
    steps: Array.from({ length: 4 }, (_, index) => ({ pin: 30 + offset + index * 10, direction: 'cw' as const })),
  },
]

const solved = (sequences: LayerSequence[]) => ({
  sequences,
  linesPerLayer: [4],
  metersPerLayer: [1],
  meanCoverage: 0.5,
  lineOrder: [0, 0, 0, 0],
  stoppedBecause: 'noGain' as const,
})

const buildProjectWithArchive = (threadsMayDiffer: boolean): Project => {
  const base: Project = {
    ...createProject('Test', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,'),
    threads: [{ id: 'a', name: 'Red', hex: '#ff0000' }],
  }
  const first = withNewResult(base, solved(buildSequences(0)))
  const firstHash = hashSequences(buildSequences(0))
  const withProgress: Project = {
    ...first,
    progressBySequencesHash: { [firstHash]: { position: 3, bookmarks: [], blockSize: 1, tempoMs: 800 } },
  }
  const edited = threadsMayDiffer
    ? { ...withProgress, threads: [{ id: 'a', name: 'Red', hex: '#aa0000' }] }
    : withProgress
  const next = withNewResult(edited, solved(buildSequences(1)))
  if (!threadsMayDiffer) return next
  const archived = next.archivedResults[firstHash]
  const { inputThreads: _threads, inputFrame: _frame, ...legacyResult } = archived.result
  return { ...next, archivedResults: { [firstHash]: { ...archived, result: legacyResult, threadsMayDiffer: true } } }
}

afterEach(cleanup)

const renderPanel = (project: Project) =>
  render(<SpinPanel project={project} getLatestProject={() => project} onProjectChange={vi.fn()} />)

describe('SpinPanel', () => {
  it('offers no selector without archived results', () => {
    const project = buildProjectWithArchive(false)
    renderPanel({ ...project, archivedResults: {} })
    expect(screen.queryByLabelText('Sequence:')).toBeNull()
  })

  it('offers current and archived sequences with the archived step count', () => {
    renderPanel(buildProjectWithArchive(false))
    const options = within(screen.getByLabelText('Sequence:')).getAllByRole('option').map((option) => option.textContent)
    expect(options[0]).toBe('Current')
    expect(options[1]).toMatch(/^Archived on .+ \(step 3\/5\)$/)
  })

  it('runs the archived sequence with its own progress and warns when threads may differ', () => {
    renderPanel(buildProjectWithArchive(true))
    expect(screen.queryByText(/Colors were changed after this computation/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Sequence:'), { target: { value: hashSequences(buildSequences(0)) } })
    expect(screen.getByText('Colors were changed after this computation – color names may differ.')).toBeTruthy()
    expect(screen.getByText('Step 2 / 4')).toBeTruthy()
  })

  it('works with only archived results when the current result is outdated', () => {
    const project = buildProjectWithArchive(false)
    renderPanel({ ...project, result: undefined })
    expect(within(screen.getByLabelText('Sequence:')).getAllByRole('option')).toHaveLength(1)
    expect(screen.getByText('Step 2 / 4')).toBeTruthy()
  })

  it('survives a broken archive with fewer threads than layers and keeps Current usable', () => {
    const project = buildProjectWithArchive(false)
    const hash = hashSequences(buildSequences(0))
    const archived = project.archivedResults[hash]
    const twoLayers = [...buildSequences(0), ...buildSequences(5)]
    const broken = { ...archived, threads: [], result: { ...archived.result, sequences: twoLayers } }
    renderPanel({ ...project, archivedResults: { [hash]: broken } })
    expect(screen.getByLabelText('Sequence:')).toBeTruthy()
    expect(screen.getByText(/Color 1/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Sequence:'), { target: { value: hash } })
    expect(screen.getByText(/Color 1\/2: Color 1/)).toBeTruthy()
  })
})
