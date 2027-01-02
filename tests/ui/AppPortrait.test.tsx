// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import App from '../../src/ui/App.tsx'
import { createProject, loadProjectData } from '../../src/ui/projectFile.ts'
import { SubjectDetectionError } from '../../src/ui/subjectDetection.ts'
import { hasSecondaryInputChanged, isResultCurrent, serializeProject } from '../../src/domain/project.ts'
import type { Project } from '../../src/domain/project.ts'
import { defaultPortraitPrep } from '../../src/domain/portraitPrep.ts'
import type { GrayImage } from '../../src/domain/subjectMask.ts'
import type { SolveResult } from '../../src/engine/solver.ts'

const storageMock = vi.hoisted(() => ({ saveProject: vi.fn(), loadProject: vi.fn(), listProjects: vi.fn(), saveLibrary: vi.fn(), loadLibrary: vi.fn() }))
const prepClientMock = vi.hoisted(() => ({ run: vi.fn(), dispose: vi.fn() }))
const detectSubject = vi.hoisted(() => vi.fn())
const startSolve = vi.hoisted(() => vi.fn())
const brush = vi.hoisted((): { props: { initialWeights: Float32Array; onWeightsChange: (weights: Float32Array, stroke: Uint8Array | null) => void } | null } => ({ props: null }))

vi.mock('../../src/platform/storage.ts', () => ({ storage: storageMock }))
vi.mock('../../src/ui/projectFile.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/ui/projectFile.ts')>()),
  loadProjectData: vi.fn(),
}))
vi.mock('../../src/ui/MaskBrush.tsx', () => ({
  MaskBrush: (props: NonNullable<typeof brush.props>) => {
    brush.props = props
    return <p>Importance brush</p>
  },
}))
vi.mock('../../src/worker/prepClient.ts', () => ({ createPrepClient: () => prepClientMock }))
vi.mock('../../src/ui/maskPng.ts', () => ({
  encodeMaskPng: (mask: GrayImage) => `data:image/png;base64,${mask.width}x${mask.values.reduce((total, value, index) => total + value * (index + 1), 0)}`,
  decodeMaskPng: vi.fn(),
}))
vi.mock('../../src/ui/weightsPng.ts', () => ({
  encodeWeightsPng: (weights: Float32Array) => `data:image/png;base64,${weights.reduce((total, weight) => total + weight, 0)}`,
  decodeWeightsPng: vi.fn(),
}))
vi.mock('../../src/worker/solverClient.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/worker/solverClient.ts')>()),
  startSolve,
}))
vi.mock('../../src/ui/subjectDetection.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/ui/subjectDetection.ts')>()),
  segmentationSupport: () => ({ supported: true }),
  isSubjectModelCached: async () => true,
  detectSubject,
}))

const resolution = 400
const center = 200 * resolution + 200
const fullMask: GrayImage = { width: 2, height: 2, values: new Uint8ClampedArray([255, 255, 255, 255]) }
const staleHint = /changed since this result was computed/

const buildProject = (changes: Partial<Project> = {}): Project => ({
  ...createProject('Fish', 'data:image/png;base64,', { left: 0, top: 0, size: 2 }, 'data:image/png;base64,'),
  id: 'fish',
  threads: [{ id: 'schwarz', name: 'Black', hex: '#151515' }],
  ...changes,
})

const preppedProject = (): Project => buildProject({ subjectMaskPng: 'data:image/png;base64,MASK', portraitPrep: { ...defaultPortraitPrep, enabled: true } })

const settle = (ms = 200) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole('button', { name })))
const switchOnPortraitPrep = () => act(async () => void fireEvent.click(screen.getByRole('switch', { name: 'Portrait prep' })))
const lastSaved = (): Project => storageMock.saveProject.mock.lastCall?.[0] as Project

const openProject = async (project: Project, subjectMask?: GrayImage) => {
  vi.mocked(loadProjectData).mockResolvedValue({
    image: { width: 2, height: 2, rgba: new Uint8ClampedArray(16) },
    weights: new Float32Array(resolution * resolution).fill(1),
    target: new Float32Array(resolution * resolution * 3),
    ...(subjectMask ? { subjectMask } : {}),
  })
  storageMock.loadProject.mockReset()
  storageMock.loadProject.mockResolvedValueOnce(undefined).mockResolvedValue(project)
  await act(async () => void render(<App />))
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  await act(async () => void fireEvent.change(input, { target: { files: [new File([serializeProject(project)], 'fish.json')] } }))
  await settle(20)
}

let finishDetection: (mask: GrayImage) => void = () => {}
let failDetection: (error: Error) => void = () => {}
let finishSolve: (result: SolveResult) => void = () => {}
const cancelSolve = vi.fn()
const cancelDetection = vi.fn()

beforeEach(() => {
  storageMock.listProjects.mockResolvedValue([])
  storageMock.saveProject.mockResolvedValue(undefined)
  storageMock.loadLibrary.mockResolvedValue([])
  prepClientMock.run.mockImplementation(async () => ({ target: new Float32Array(resolution * resolution * 3).fill(0.3) }))
  detectSubject.mockImplementation(() => {
    const result = new Promise<GrayImage>((resolve, reject) => {
      finishDetection = resolve
      failDetection = reject
    })
    return {
      result,
      cancel() {
        cancelDetection()
        failDetection(new SubjectDetectionError('cancelled', 'cancelled'))
      },
    }
  })
  startSolve.mockImplementation(() => ({ result: new Promise<SolveResult>((resolve) => (finishSolve = resolve)), cancel: cancelSolve }))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  for (const mock of [...Object.values(storageMock), prepClientMock.run, detectSubject, startSolve, cancelSolve, cancelDetection]) mock.mockReset()
})

describe('App importance brush', () => {
  it('records strokes over the automatic mark and keeps them when the mark is switched off', async () => {
    await openProject({ ...preppedProject(), subjectMarkKey: '' }, fullMask)
    await settle()
    const marked = brush.props!.initialWeights
    expect(marked[center]).toBe(4)
    const edited = marked.slice()
    const stroke = new Uint8Array(edited.length)
    edited[center] = 0.25
    stroke[center] = 1
    stroke[center + 1] = 1
    await act(async () => brush.props!.onWeightsChange(edited, stroke))
    await click('Adjust')
    await act(async () => void fireEvent.click(screen.getByRole('switch', { name: 'Mark subject as important' })))
    await click('Brush')
    const unmarked = brush.props!.initialWeights
    expect([unmarked[center], unmarked[center + 1], unmarked[center + 2]]).toEqual([0.25, 4, 1])
    expect(lastSaved()).toMatchObject({ subjectMarkKey: '' })
    expect(lastSaved().paintedMaskPng).toMatch(/^data:image\/png/)
  })

  it('opens an older portrait project without touching its weights', async () => {
    const older = preppedProject()
    delete older.subjectMarkKey
    await openProject(older, fullMask)
    await settle()
    expect(brush.props!.initialWeights[center]).toBe(1)
    await click('Rim')
    expect(lastSaved().weightsPng).toBe(older.weightsPng)
  })
})

describe('App subject detection while painting', () => {
  it('keeps the brush open so that a running stroke is not lost', async () => {
    let finishPrep: (result: { target: Float32Array }) => void = () => {}
    prepClientMock.run.mockImplementation(() => new Promise((resolve) => (finishPrep = resolve)))
    await openProject(buildProject())
    await click('Adjust')
    await switchOnPortraitPrep()
    await click('Brush')
    const brushElement = screen.getByText('Importance brush')
    await act(async () => finishDetection(fullMask))
    expect(screen.getByText('Preparing portrait…')).toBeTruthy()
    expect(screen.getByText('Importance brush')).toBe(brushElement)
    await settle()
    await act(async () => finishPrep({ target: new Float32Array(resolution * resolution * 3).fill(0.3) }))
    expect(screen.queryByText('Preparing portrait…')).toBeNull()
    expect(screen.getByText('Importance brush')).toBe(brushElement)
    expect(brush.props!.initialWeights[center]).toBe(4)
  })

  it('never shows the photo of another project in the brush', async () => {
    await openProject(buildProject())
    expect(screen.getByText('Importance brush')).toBeTruthy()
    await click('Project list')
    cleanup()
    prepClientMock.run.mockImplementation(() => new Promise(() => {}))
    await openProject({ ...preppedProject(), id: 'other' }, fullMask)
    await settle()
    expect(screen.queryByText('Importance brush')).toBeNull()
  })
})

describe('App subject detection during a computation', () => {
  const solved: SolveResult = {
    sequences: [{ start: { pin: 0, direction: 'cw' }, steps: [{ pin: 30, direction: 'cw' }] }],
    linesPerLayer: [1],
    metersPerLayer: [1],
    meanCoverage: 0.5,
    lineOrder: [0],
    stoppedBecause: 'budget',
  }

  it('keeps the computation running and marks its result as outdated', async () => {
    await openProject(buildProject())
    await click('Adjust')
    await switchOnPortraitPrep()
    await click('Compute')
    await click('Start computation')
    expect(startSolve).toHaveBeenCalledTimes(1)
    await act(async () => finishDetection(fullMask))
    expect(cancelSolve).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    await settle()
    await act(async () => finishSolve(solved))
    await settle()
    expect(cancelSolve).not.toHaveBeenCalled()
    expect(isResultCurrent(lastSaved())).toBe(true)
    expect(hasSecondaryInputChanged(lastSaved())).toBe(true)
    expect(screen.getByText(staleHint)).toBeTruthy()
  })
})

describe('App failed portrait preparation', () => {
  const failedText = /portrait could not be prepared/i

  it('shows the failure and recovers with Try again', async () => {
    prepClientMock.run.mockRejectedValueOnce(new Error('boom'))
    await openProject(preppedProject(), fullMask)
    await settle()
    expect(screen.getByRole('alert').textContent).toMatch(failedText)
    expect(screen.queryByText('Preparing portrait…')).toBeNull()
    expect(prepClientMock.run).toHaveBeenCalledTimes(1)
    await click('Try again')
    await settle()
    expect(screen.queryByText(failedText)).toBeNull()
    expect(screen.getByText('Importance brush')).toBeTruthy()
  })

  it('stays usable without the portrait prep', async () => {
    prepClientMock.run.mockRejectedValue(new Error('boom'))
    await openProject(preppedProject(), fullMask)
    await settle()
    await click('Compute')
    expect(screen.getByText(failedText)).toBeTruthy()
    await click('Switch off portrait prep')
    expect(screen.getByRole('button', { name: 'Start computation' })).toBeTruthy()
    expect(screen.queryByText(failedText)).toBeNull()
  })

  it('offers the retry in the Adjust step too', async () => {
    prepClientMock.run.mockRejectedValueOnce(new Error('boom'))
    await openProject(preppedProject(), fullMask)
    await click('Adjust')
    await settle()
    expect(screen.getAllByText(failedText)).toHaveLength(1)
    await click('Try again')
    await settle()
    expect(screen.queryByText(failedText)).toBeNull()
  })
})

describe('App portrait prep without a detected subject', () => {
  const noSubjectText = /no subject has been detected yet/i
  const enabledWithoutMask = (): Project => buildProject({ portraitPrep: { ...defaultPortraitPrep, enabled: true } })

  it('says so after opening and detects the subject from any step that uses the photo', async () => {
    await openProject(enabledWithoutMask())
    await click('Compute')
    expect(screen.getByText(noSubjectText)).toBeTruthy()
    expect(detectSubject).not.toHaveBeenCalled()
    await click('Detect subject')
    expect(detectSubject).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/finding the subject/i)).toBeTruthy()
    expect(screen.queryByText(noSubjectText)).toBeNull()
    await act(async () => finishDetection(fullMask))
    await settle()
    expect(prepClientMock.run).toHaveBeenCalled()
    expect(lastSaved().portraitPrep?.enabled).toBe(true)
    expect(lastSaved().subjectMaskPng).toBeTruthy()
  })

  it('can be switched off from the notice', async () => {
    await openProject(enabledWithoutMask())
    await click('Switch off portrait prep')
    expect(screen.queryByText(noSubjectText)).toBeNull()
    await click('Adjust')
    expect((screen.getByRole('switch', { name: 'Portrait prep' }) as HTMLInputElement).checked).toBe(false)
  })

  it('shows the same state once in the Adjust step', async () => {
    await openProject(enabledWithoutMask())
    await click('Adjust')
    expect(screen.getAllByText(noSubjectText)).toHaveLength(1)
    await click('Detect subject')
    expect(detectSubject).toHaveBeenCalledTimes(1)
  })

  it('tells outside the Adjust step that the detection failed and offers another try', async () => {
    await openProject(enabledWithoutMask())
    await click('Compute')
    await click('Detect subject')
    await act(async () => failDetection(new SubjectDetectionError('network', 'offline')))
    expect(screen.getByRole('alert').textContent).toMatch(/could not be downloaded/)
    await click('Try again')
    expect(detectSubject).toHaveBeenCalledTimes(2)
    await act(async () => finishDetection(fullMask))
    await settle()
    expect(lastSaved().portraitPrep?.enabled).toBe(true)
  })
})

describe('App leaving a project during the first detection', () => {
  it('stops the detection and offers it again when the project is reopened', async () => {
    const project = buildProject()
    storageMock.listProjects.mockResolvedValue([{ id: project.id, name: project.name, createdAt: project.createdAt }])
    await openProject(project)
    await click('Adjust')
    await switchOnPortraitPrep()
    await click('Project list')
    expect(cancelDetection).toHaveBeenCalledTimes(1)
    const saved = lastSaved()
    expect(saved.portraitPrep?.enabled).toBe(true)
    storageMock.loadProject.mockResolvedValue(saved)
    await click(/^Open/)
    await settle(20)
    expect(screen.getByRole('button', { name: 'Detect subject' })).toBeTruthy()
    expect(screen.queryByText(/finding the subject/i)).toBeNull()
  })
})

describe('App changes during Detect again', () => {
  const startDetectAgain = async () => {
    await openProject({ ...preppedProject(), subjectMarkKey: '' }, fullMask)
    await click('Adjust')
    await settle()
    await click('Detect again')
  }

  it('keeps settings that were changed while the detection ran', async () => {
    await startDetectAgain()
    const gray = () => screen.getByRole('slider', { name: 'Background gray' }) as HTMLInputElement
    await act(async () => void fireEvent.change(gray(), { target: { value: '60' } }))
    await act(async () => finishDetection({ width: 2, height: 2, values: new Uint8ClampedArray([255, 0, 0, 0]) }))
    await settle()
    expect(gray().value).toBe('60')
    expect(lastSaved().portraitPrep?.backgroundGray).toBe(60)
  })
})
