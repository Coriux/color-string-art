// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { usePortraitPrep } from '../../src/ui/usePortraitPrep.ts'
import { createProject } from '../../src/ui/projectFile.ts'
import { defaultPortraitPrep } from '../../src/domain/portraitPrep.ts'
import type { Project } from '../../src/domain/project.ts'
import type { LoadedProjectData } from '../../src/ui/projectFile.ts'

const prepClientMock = vi.hoisted(() => ({ run: vi.fn(), dispose: vi.fn() }))

vi.mock('../../src/worker/prepClient.ts', () => ({ createPrepClient: () => prepClientMock }))

afterEach(() => {
  cleanup()
  prepClientMock.run.mockReset()
})

const resolution = 400
const coverage = new Float32Array(resolution * resolution).fill(1)

const buildProject = (backgroundGray: number): Project => ({
  ...createProject('Cat', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,', 'data:image/png;base64,MASK'),
  id: 'cat',
  portraitPrep: { ...defaultPortraitPrep, enabled: true, backgroundGray },
})

const data = (weights: Float32Array): LoadedProjectData => ({
  image: { width: 1, height: 1, rgba: new Uint8ClampedArray(4) },
  weights,
  target: new Float32Array(resolution * resolution * 3),
  subjectMask: { width: 1, height: 1, values: new Uint8ClampedArray([255]) },
})

describe('usePortraitPrep subject importance', () => {
  it('marks the subject once and keeps later brush edits when only the look changes', async () => {
    prepClientMock.run.mockImplementation(async () => ({ target: new Float32Array(3), coverage: coverage.slice() }))
    const onWeightsChange = vi.fn()
    const initialWeights = new Float32Array(resolution * resolution).fill(1)
    const { rerender } = renderHook((props: { project: Project; data: LoadedProjectData }) =>
      usePortraitPrep({ ...props, onSettingsChange: vi.fn(), onMaskChange: vi.fn(), onWeightsChange }),
    { initialProps: { project: buildProject(108), data: data(initialWeights) } })
    await waitFor(() => expect(onWeightsChange).toHaveBeenCalledTimes(1))
    const edited = (onWeightsChange.mock.calls[0][0] as Float32Array).slice()
    edited[200 * resolution + 200] = 0.25
    rerender({ project: buildProject(108), data: data(edited) })
    rerender({ project: buildProject(90), data: data(edited) })
    await waitFor(() => expect(prepClientMock.run).toHaveBeenCalledTimes(2))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(onWeightsChange).toHaveBeenCalledTimes(1)
  })
})
