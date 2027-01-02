// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { usePortraitPrep } from '../../src/ui/usePortraitPrep.ts'
import { createProject } from '../../src/ui/projectFile.ts'
import { defaultPortraitPrep } from '../../src/domain/portraitPrep.ts'
import { SubjectDetectionError } from '../../src/ui/subjectDetection.ts'
import type { GrayImage } from '../../src/domain/subjectMask.ts'
import { subjectMarkKeyOf } from '../../src/domain/subjectImportance.ts'
import type { Project } from '../../src/domain/project.ts'
import type { LoadedProjectData } from '../../src/ui/projectFile.ts'

const prepClientMock = vi.hoisted(() => ({ run: vi.fn(), dispose: vi.fn() }))

const detectSubject = vi.hoisted(() => vi.fn())

vi.mock('../../src/ui/maskPng.ts', () => ({ encodeMaskPng: () => 'data:image/png;base64,NEW' }))
vi.mock('../../src/ui/subjectDetection.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/ui/subjectDetection.ts')>()),
  segmentationSupport: () => ({ supported: true }),
  isSubjectModelCached: async () => true,
  detectSubject,
}))
vi.mock('../../src/worker/prepClient.ts', () => ({ createPrepClient: () => prepClientMock }))

afterEach(() => {
  cleanup()
  prepClientMock.run.mockReset()
})

const resolution = 400
const center = 200 * resolution + 200
const rightSide = 200 * resolution + 390

const buildProject = (changes: Partial<Project> = {}): Project => ({
  ...createProject('Cat', 'data:image/png;base64,', { left: 0, top: 0, size: 2 }, 'data:image/png;base64,', 'data:image/png;base64,MASK'),
  id: 'cat',
  portraitPrep: { ...defaultPortraitPrep, enabled: true },
  ...changes,
})

const fullMask = { width: 2, height: 2, values: new Uint8ClampedArray([255, 255, 255, 255]) }
const leftMask = { width: 2, height: 2, values: new Uint8ClampedArray([255, 0, 255, 0]) }

const buildData = (weights: Float32Array, changes: Partial<LoadedProjectData> = {}): LoadedProjectData => ({
  image: { width: 2, height: 2, rgba: new Uint8ClampedArray(16) },
  weights,
  target: new Float32Array(resolution * resolution * 3),
  subjectMask: fullMask,
  ...changes,
})

const evenWeights = (value: number) => new Float32Array(resolution * resolution).fill(value)
const settle = (ms = 250) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))

interface HookProps {
  project: Project
  data: LoadedProjectData
}

const renderPrep = (initialProps: HookProps) => {
  const onSubjectMarkChange = vi.fn()
  const onSettingsChange = vi.fn()
  const onMaskChange = vi.fn()
  const rendered = renderHook(
    (props: HookProps) => usePortraitPrep({ ...props, onSettingsChange, onMaskChange, onSubjectMarkChange }),
    { initialProps },
  )
  return { ...rendered, onSubjectMarkChange, onSettingsChange, onMaskChange }
}

const resolvePrep = () => prepClientMock.run.mockImplementation(async () => ({ target: new Float32Array(3) }))

describe('usePortraitPrep subject importance', () => {
  it('marks a newly detected subject once and ignores later changes of the look', async () => {
    resolvePrep()
    const project = buildProject()
    const { rerender, onSubjectMarkChange } = renderPrep({ project, data: buildData(evenWeights(1)) })
    expect(onSubjectMarkChange).toHaveBeenCalledTimes(1)
    const [marked, key] = onSubjectMarkChange.mock.calls[0] as [Float32Array, string]
    expect(marked[center]).toBe(4)
    expect(key).toBe(subjectMarkKeyOf(project))
    rerender({ project: { ...project, subjectMarkKey: key }, data: buildData(marked) })
    rerender({ project: { ...project, subjectMarkKey: key, portraitPrep: { ...project.portraitPrep!, backgroundGray: 90 } }, data: buildData(marked) })
    await settle()
    expect(onSubjectMarkChange).toHaveBeenCalledTimes(1)
  })

  it('leaves the saved importance brush alone when a project is opened', async () => {
    resolvePrep()
    const saved = evenWeights(4)
    saved[center] = 0.25
    const project = buildProject()
    const { onSubjectMarkChange } = renderPrep({ project: { ...project, subjectMarkKey: subjectMarkKeyOf(project) }, data: buildData(saved) })
    await settle()
    expect(prepClientMock.run).toHaveBeenCalledTimes(1)
    expect(onSubjectMarkChange).not.toHaveBeenCalled()
  })

  it('unmarks an area that left the subject and keeps painted strokes there', () => {
    resolvePrep()
    const before = buildProject()
    const weights = evenWeights(4)
    const painted = new Uint8Array(weights.length)
    painted[rightSide - 5] = 1
    weights[center] = 0.25
    painted[center] = 1
    const { onSubjectMarkChange } = renderPrep({
      project: { ...before, subjectMarkKey: subjectMarkKeyOf(before), subjectMaskPng: 'data:image/png;base64,LEFT' },
      data: buildData(weights, { subjectMask: leftMask, painted }),
    })
    const next = onSubjectMarkChange.mock.calls[0][0] as Float32Array
    expect(next[rightSide]).toBe(1)
    expect(next[rightSide - 5]).toBe(4)
    expect(next[center]).toBe(0.25)
    expect(next[200 * resolution + 10]).toBe(4)
  })

  it('clears the automatic mark when the switch goes off', () => {
    resolvePrep()
    const before = buildProject()
    const off = { ...before, subjectMarkKey: subjectMarkKeyOf(before), portraitPrep: { ...before.portraitPrep!, markSubjectImportant: false } }
    const { onSubjectMarkChange } = renderPrep({ project: off, data: buildData(evenWeights(4)) })
    const [next, key] = onSubjectMarkChange.mock.calls[0] as [Float32Array, string]
    expect(next[center]).toBe(1)
    expect(key).toBe('')
  })
})

describe('usePortraitPrep preparation', () => {
  it('does not prepare again when only the importance brush or the name changes', async () => {
    resolvePrep()
    const project = { ...buildProject(), subjectMarkKey: subjectMarkKeyOf(buildProject()) }
    const { rerender, result } = renderPrep({ project, data: buildData(evenWeights(4)) })
    await waitFor(() => expect(result.current.isPreparing).toBe(false))
    rerender({ project: { ...project, name: 'Kitten' }, data: buildData(evenWeights(1)) })
    await settle()
    expect(prepClientMock.run).toHaveBeenCalledTimes(1)
  })
})

describe('usePortraitPrep detection', () => {
  const pendingDetection = () => {
    let finish: (mask: GrayImage) => void = () => {}
    detectSubject.mockImplementation(() => {
      let fail: (error: Error) => void = () => {}
      const result = new Promise<GrayImage>((resolve, reject) => {
        finish = resolve
        fail = reject
      })
      return { result, cancel: () => fail(new SubjectDetectionError('cancelled', 'cancelled')) }
    })
    return (mask: GrayImage) => act(async () => finish(mask))
  }

  it('keeps subject corrections painted while the detection runs again', async () => {
    resolvePrep()
    const finish = pendingDetection()
    const project = buildProject()
    const { result, rerender, onMaskChange } = renderPrep({ project, data: buildData(evenWeights(1)) })
    await act(async () => result.current.panel!.card.onDetectAgain())
    const corrected: GrayImage = { width: 2, height: 2, values: new Uint8ClampedArray([255, 0, 255, 255]) }
    const stroke: GrayImage = { width: 2, height: 2, values: new Uint8ClampedArray([255, 255, 0, 0]) }
    act(() => result.current.panel!.correction!.onMaskChange(corrected, stroke))
    rerender({ project, data: buildData(evenWeights(1), { subjectMask: corrected }) })
    await finish({ width: 2, height: 2, values: new Uint8ClampedArray([0, 255, 0, 255]) })
    expect(Array.from((onMaskChange.mock.lastCall![0] as GrayImage).values)).toEqual([255, 0, 0, 255])
  })

  it('takes over the detected subject unchanged when earlier corrections were not repeated', async () => {
    resolvePrep()
    const finish = pendingDetection()
    const { result, onMaskChange } = renderPrep({ project: buildProject(), data: buildData(evenWeights(1)) })
    act(() => result.current.panel!.correction!.onMaskChange(fullMask, fullMask))
    await act(async () => result.current.panel!.card.onDetectAgain())
    await finish(leftMask)
    expect(onMaskChange.mock.lastCall![0]).toEqual(leftMask)
  })

  it('does not write into the next project when a detection ends because another photo was chosen', async () => {
    resolvePrep()
    pendingDetection()
    const first = buildProject({ subjectMaskPng: undefined })
    const data = buildData(evenWeights(1), { subjectMask: undefined })
    const { result, rerender, onSettingsChange, onMaskChange } = renderPrep({ project: first, data })
    await act(async () => result.current.panel!.card.onEnable())
    onSettingsChange.mockClear()
    rerender({ project: { ...first, id: 'next' }, data })
    await settle(20)
    expect(onSettingsChange).not.toHaveBeenCalled()
    expect(onMaskChange).not.toHaveBeenCalled()
  })
})
