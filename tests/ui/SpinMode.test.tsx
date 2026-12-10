// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SpinMode } from '../../src/ui/SpinMode.tsx'
import { createProject } from '../../src/ui/projectFile.ts'
import type { Project } from '../../src/domain/project.ts'
import type { SpinSource } from '../../src/ui/spinSource.ts'

const sequencesHash = 'hash-keys'

const buildProject = (): Project => ({
  ...createProject('Test', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,'),
  threads: [{ id: 'a', name: 'Red', hex: '#ff0000' }],
  result: {
    sequences: [
      {
        start: { pin: 0, direction: 'cw' },
        steps: Array.from({ length: 12 }, (_, index) => ({ pin: 30 + index * 10, direction: 'cw' as const })),
      },
    ],
    linesPerLayer: [12],
    metersPerLayer: [1],
    meanCoverage: 0.5,
    sequencesHash,
  },
})

const buildSource = (project: Project): SpinSource => ({
  projectId: project.id,
  result: project.result!,
  threads: project.threads,
  frame: project.frame,
  numbering: project.numbering,
  threadsMayDiffer: false,
})

const renderSpinMode = (project: Project, onProjectChange = vi.fn(), source: SpinSource = buildSource(project)) =>
  render(<SpinMode project={project} source={source} getLatestProject={() => project} onProjectChange={onProjectChange} />)

afterEach(cleanup)

describe('SpinMode keyboard handling', () => {
  it('confirms the color on Enter with a focused Next button without a native click starting a block', async () => {
    const project = buildProject()
    const onProjectChange = vi.fn()
    renderSpinMode(project, onProjectChange)
    const nextButton = screen.getByRole('button', { name: 'Next' })
    await act(async () => fireEvent.click(nextButton))
    expect(screen.getByText('Enter = confirm')).toBeTruthy()
    nextButton.focus()

    const enterAllowedNativeClick = fireEvent.keyDown(nextButton, { key: 'Enter' })
    expect(enterAllowedNativeClick).toBe(false)
    expect(document.activeElement).not.toBe(nextButton)
    expect(fireEvent.keyUp(nextButton, { key: 'Enter' })).toBe(false)

    const lastChange = onProjectChange.mock.calls.at(-1)![0]
    expect(lastChange.progressBySequencesHash[sequencesHash].position).toBe(1)
    expect(screen.queryByText('Enter = confirm')).toBeNull()
  })

  it.each([
    ['range input', () => screen.getByRole('slider')],
    ['select', () => screen.getByRole('combobox')],
  ])('prevents the native ArrowLeft change on a focused %s but still steps back', async (_name, findControl) => {
    const project = {
      ...buildProject(),
      progressBySequencesHash: { [sequencesHash]: { position: 3, bookmarks: [], blockSize: 1, tempoMs: 800 } },
    }
    const onProjectChange = vi.fn()
    renderSpinMode(project, onProjectChange)
    const control = findControl()
    control.focus()
    const allowedNativeChange = fireEvent.keyDown(control, { key: 'ArrowLeft' })
    expect(allowedNativeChange).toBe(false)
    expect(onProjectChange.mock.calls.at(-1)![0].progressBySequencesHash[sequencesHash].position).toBe(2)
  })

  it('does not prevent ArrowLeft on other targets', () => {
    renderSpinMode(buildProject())
    expect(fireEvent.keyDown(window, { key: 'ArrowLeft' })).toBe(true)
  })

  it('ignores repeated and modified key events', async () => {
    const project = buildProject()
    const onProjectChange = vi.fn()
    renderSpinMode(project, onProjectChange)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Next' })))
    fireEvent.keyDown(window, { key: 'Enter', repeat: true })
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    expect(screen.getByText('Enter = confirm')).toBeTruthy()
  })

  it('shows the last pin and the finish text at the end', () => {
    const project = {
      ...buildProject(),
      progressBySequencesHash: { [sequencesHash]: { position: 13, bookmarks: [], blockSize: 1, tempoMs: 800 } },
    }
    renderSpinMode(project)
    expect(screen.getByText('140')).toBeTruthy()
    expect(screen.getByText('Done – all colors strung.')).toBeTruthy()
  })
})

describe('SpinMode focus handling', () => {
  it('blurs the tempo slider after a change so Space advances', async () => {
    renderSpinMode(buildProject())
    const slider = screen.getByRole('slider')
    slider.focus()
    fireEvent.change(slider, { target: { value: '0.5' } })
    expect(document.activeElement).not.toBe(slider)
    await act(async () => fireEvent.keyDown(slider, { key: ' ' }))
    expect(screen.getByText('Enter = confirm')).toBeTruthy()
  })

  it('does not treat a focused range or select as typing targets', async () => {
    renderSpinMode(buildProject())
    const slider = screen.getByRole('slider')
    slider.focus()
    await act(async () => fireEvent.keyDown(slider, { key: ' ' }))
    expect(screen.getByText('Enter = confirm')).toBeTruthy()
  })

  it('blurs the block size select after a change', () => {
    renderSpinMode(buildProject())
    const select = screen.getByRole('combobox')
    select.focus()
    fireEvent.change(select, { target: { value: '5' } })
    expect(document.activeElement).not.toBe(select)
  })

  it('keeps swallowing keys in the free block size field and blurs it on Enter', async () => {
    renderSpinMode(buildProject())
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'free' } })
    const field = screen.getByLabelText('Custom block size')
    field.focus()
    await act(async () => fireEvent.keyDown(field, { key: ' ' }))
    expect(screen.queryByText('Enter = confirm')).toBeNull()
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(document.activeElement).not.toBe(field)
    expect(screen.queryByText('Enter = confirm')).toBeNull()
  })
})
