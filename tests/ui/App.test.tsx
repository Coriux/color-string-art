// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from '../../src/ui/App.tsx'
import { createProject, loadProjectData } from '../../src/ui/projectFile.ts'
import { serializeProject } from '../../src/domain/project.ts'
import type { Project } from '../../src/domain/project.ts'
import { defaultPortraitPrep } from '../../src/domain/portraitPrep.ts'

const storageMock = vi.hoisted(() => ({
  saveProject: vi.fn(),
  loadProject: vi.fn(),
  listProjects: vi.fn(),
  saveLibrary: vi.fn(),
  loadLibrary: vi.fn(),
}))

vi.mock('../../src/platform/storage.ts', () => ({ storage: storageMock }))

vi.mock('../../src/ui/projectFile.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/ui/projectFile.ts')>()),
  loadProjectData: vi.fn(),
}))

vi.mock('../../src/ui/MaskBrush.tsx', () => ({ MaskBrush: () => null }))

const prepClientMock = vi.hoisted(() => ({ run: vi.fn(), dispose: vi.fn() }))

vi.mock('../../src/worker/prepClient.ts', () => ({ createPrepClient: () => prepClientMock }))

const buildProject = (): Project => ({
  ...createProject('Fish', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,'),
  id: 'existing-id',
})

const importFile = async (project: Project) => {
  await act(async () => {
    render(<App />)
  })
  const file = new File([serializeProject(project)], 'fish.json', { type: 'application/json' })
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } })
  })
}

beforeEach(() => {
  storageMock.listProjects.mockResolvedValue([])
  storageMock.saveProject.mockResolvedValue(undefined)
  storageMock.loadProject.mockResolvedValue(undefined)
  storageMock.loadLibrary.mockResolvedValue([])
  vi.mocked(loadProjectData).mockResolvedValue({
    image: { width: 1, height: 1, rgba: new Uint8ClampedArray(4) },
    weights: new Float32Array(1),
    target: new Float32Array(1),
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Object.values(storageMock).forEach((mock) => mock.mockReset())
  prepClientMock.run.mockReset()
})

describe('App import', () => {
  it('saves under the same id without asking when no project exists yet', async () => {
    const confirm = vi.spyOn(window, 'confirm')
    await importFile(buildProject())
    expect(confirm).not.toHaveBeenCalled()
    expect(storageMock.saveProject.mock.calls[0][0].id).toBe('existing-id')
  })

  it('overwrites an existing project when the user confirms', async () => {
    storageMock.loadProject.mockResolvedValueOnce({ ...buildProject(), name: 'Old' })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await importFile(buildProject())
    expect(confirm).toHaveBeenCalledWith('A project with this ID already exists (Old). OK = overwrite, Cancel = import as copy.')
    expect(storageMock.saveProject.mock.calls[0][0]).toMatchObject({ id: 'existing-id', name: 'Fish' })
  })

  it('imports as a copy with a new id and name suffix when the user declines', async () => {
    storageMock.loadProject.mockResolvedValueOnce({ ...buildProject(), name: 'Old' })
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    await importFile(buildProject())
    const saved = storageMock.saveProject.mock.calls[0][0]
    expect(saved.id).not.toBe('existing-id')
    expect(saved.name).toBe('Fish (copy)')
  })
})

describe('App save errors', () => {
  it('shows a persistent banner when saving fails and clears it after a successful save', async () => {
    storageMock.loadProject.mockResolvedValueOnce(undefined).mockResolvedValue(buildProject())
    await importFile(buildProject())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rim' })).toBeTruthy())
    storageMock.saveProject.mockRejectedValueOnce(new Error('full'))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Rim' })))
    await waitFor(() => expect(screen.getByText('Saving failed – please export a backup.')).toBeTruthy())
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Colors' })))
    await waitFor(() => expect(screen.queryByText('Saving failed – please export a backup.')).toBeNull())
  })

  it('stays on the project and shows the banner when saving fails on the way back to the list', async () => {
    storageMock.loadProject.mockResolvedValueOnce(undefined).mockResolvedValue(buildProject())
    await importFile(buildProject())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rim' })).toBeTruthy())
    storageMock.saveProject.mockRejectedValueOnce(new Error('full'))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Project list' })))
    expect(screen.getByText('Saving failed – please export a backup.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Rim' })).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Project list' })))
    expect(screen.queryByRole('button', { name: 'Rim' })).toBeNull()
  })
})

describe('App steps', () => {
  it('places the Adjust step between Image and Brush', async () => {
    storageMock.loadProject.mockResolvedValueOnce(undefined)
    storageMock.loadProject.mockResolvedValue(buildProject())
    await importFile(buildProject())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rim' })).toBeTruthy())
    const labels = Array.from(document.querySelectorAll('.stepper button')).map((button) => button.textContent?.replace(/^\d+/, ''))
    expect(labels).toEqual(['Image', 'Adjust', 'Brush', 'Colors', 'Rim', 'Compute', 'String'])
  })
})

describe('App vivid colors', () => {
  const clickButton = (name: string) => act(async () => fireEvent.click(screen.getByRole('button', { name })))
  const saturationSlider = () => screen.getByRole('slider', { name: 'Saturation' }) as HTMLInputElement
  const adjustmentsSwitch = () => screen.getByRole('switch', { name: 'Enable adjustments' }) as HTMLInputElement
  const vividSwitch = () => screen.getByRole('switch', { name: 'Vivid colors' }) as HTMLInputElement

  it('sets the visible saturation slider to +100 when switched on and back when switched off', async () => {
    storageMock.loadProject.mockResolvedValueOnce(undefined).mockResolvedValue(buildProject())
    await importFile(buildProject())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Colors' })).toBeTruthy())
    await clickButton('Colors')
    expect(vividSwitch().checked).toBe(false)
    await act(async () => fireEvent.click(vividSwitch()))
    expect(vividSwitch().checked).toBe(true)
    await clickButton('Adjust')
    expect(saturationSlider().value).toBe('100')
    expect(adjustmentsSwitch().checked).toBe(true)
    expect(storageMock.saveProject.mock.lastCall?.[0]).toMatchObject({ vividColors: true, adjustments: { enabled: true, saturation: 100 } })
    await clickButton('Colors')
    await act(async () => fireEvent.click(vividSwitch()))
    await clickButton('Adjust')
    expect(saturationSlider().value).toBe('0')
    expect(adjustmentsSwitch().checked).toBe(false)
  })
})

describe('App classic mode', () => {
  it('switches to classic black & white and back to the previous colors', async () => {
    const project = { ...buildProject(), threads: [{ id: 'rot', name: 'Red', hex: '#C8102E' }], background: '#EEEEEE' }
    storageMock.loadProject.mockResolvedValueOnce(undefined).mockResolvedValue(project)
    await importFile(project)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Colors' })).toBeTruthy())
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Colors' })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Classic black & white' })))
    expect(screen.getByText('Thread: Black (fixed)')).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Rim' })))
    expect(storageMock.saveProject.mock.lastCall?.[0]).toMatchObject({ engine: 'classic', background: '#FFFFFF', threads: [{ id: 'schwarz' }] })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Colors' })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Color (layered)' })))
    expect(screen.getByText(/Red/)).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Rim' })))
    const saved = storageMock.saveProject.mock.lastCall?.[0] as Project
    expect(saved).toMatchObject({ engine: 'layered', background: '#EEEEEE', threads: [{ id: 'rot' }] })
    expect(saved.layeredPalette).toBeUndefined()
  })
})

describe('App portrait prep', () => {
  const preppedProject = (): Project => ({
    ...buildProject(),
    subjectMaskPng: 'data:image/png;base64,MASK',
    portraitPrep: { ...defaultPortraitPrep, enabled: true, markSubjectImportant: false },
  })

  const openPrepped = async () => {
    vi.mocked(loadProjectData).mockResolvedValue({
      image: { width: 1, height: 1, rgba: new Uint8ClampedArray(4) },
      weights: new Float32Array(1),
      target: new Float32Array(3),
      subjectMask: { width: 1, height: 1, values: new Uint8ClampedArray([255]) },
    })
    storageMock.loadProject.mockResolvedValueOnce(undefined).mockResolvedValue(preppedProject())
    await importFile(preppedProject())
  }

  it('waits for the prepped photo before showing the brush and then uses it', async () => {
    let finish: (value: { target: Float32Array; coverage: Float32Array }) => void = () => {}
    prepClientMock.run.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    await openPrepped()
    await waitFor(() => expect(screen.getByText('Preparing portrait…')).toBeTruthy())
    await waitFor(() => expect(prepClientMock.run).toHaveBeenCalledTimes(1))
    const request = prepClientMock.run.mock.calls[0][0]
    expect(request.settings.enabled).toBe(true)
    expect(request.crop).toEqual(preppedProject().crop)
    await act(async () => finish({ target: new Float32Array(3).fill(0.3), coverage: new Float32Array(1) }))
    await waitFor(() => expect(screen.queryByText('Preparing portrait…')).toBeNull())
  })

  it('does not start the prep worker for projects without portrait prep', async () => {
    storageMock.loadProject.mockResolvedValueOnce(undefined).mockResolvedValue(buildProject())
    await importFile(buildProject())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rim' })).toBeTruthy())
    expect(prepClientMock.run).not.toHaveBeenCalled()
  })
})
