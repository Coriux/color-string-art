// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SpinMode } from '../../src/ui/SpinMode.tsx'
import { createProject } from '../../src/ui/projectFile.ts'
import type { Project } from '../../src/domain/project.ts'

const sequencesHash = 'hash-keys'

const buildProject = (): Project => ({
  ...createProject('Test', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,'),
  threads: [{ id: 'a', name: 'Rot', hex: '#ff0000' }],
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

afterEach(cleanup)

describe('SpinMode keyboard handling', () => {
  it('confirms the color on Enter with a focused Weiter button without a native click starting a block', async () => {
    const project = buildProject()
    const onProjectChange = vi.fn()
    render(<SpinMode project={project} getLatestProject={() => project} onProjectChange={onProjectChange} />)
    const nextButton = screen.getByRole('button', { name: 'Weiter' })
    await act(async () => fireEvent.click(nextButton))
    expect(screen.getByText('Enter = bestätigen')).toBeTruthy()
    nextButton.focus()

    const enterAllowedNativeClick = fireEvent.keyDown(nextButton, { key: 'Enter' })
    expect(enterAllowedNativeClick).toBe(false)
    expect(document.activeElement).not.toBe(nextButton)
    expect(fireEvent.keyUp(nextButton, { key: 'Enter' })).toBe(false)

    const lastChange = onProjectChange.mock.calls.at(-1)![0]
    expect(lastChange.progressBySequencesHash[sequencesHash].position).toBe(1)
    expect(screen.queryByText('Enter = bestätigen')).toBeNull()
  })

  it('ignores repeated and modified key events', async () => {
    const project = buildProject()
    const onProjectChange = vi.fn()
    render(<SpinMode project={project} getLatestProject={() => project} onProjectChange={onProjectChange} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Weiter' })))
    fireEvent.keyDown(window, { key: 'Enter', repeat: true })
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true })
    expect(screen.getByText('Enter = bestätigen')).toBeTruthy()
  })
})
