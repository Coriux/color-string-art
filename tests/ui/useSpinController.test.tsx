// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { useSpinController } from '../../src/ui/useSpinController.ts'
import { createProject } from '../../src/ui/projectFile.ts'
import type { Project } from '../../src/domain/project.ts'
import type { SpinSource } from '../../src/ui/spinSource.ts'
import type { Speaker } from '../../src/platform/speaker.ts'

const sequencesHash = 'hash-1'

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

const buildSource = (project: Project): SpinSource => ({
  projectId: project.id,
  result: project.result!,
  threads: project.threads,
  frame: project.frame,
  numbering: project.numbering,
  threadsMayDiffer: false,
})

interface PendingSpeech {
  text: string
  resolve: () => void
}

const buildControllableSpeaker = () => {
  const pending: PendingSpeech[] = []
  const speaker: Speaker = {
    available: true,
    germanVoice: true,
    speak: (text) => new Promise<void>((resolve) => pending.push({ text, resolve })),
    cancel: vi.fn(),
  }
  return { speaker, pending }
}

const flush = () => act(async () => {})

beforeEach(() => vi.useFakeTimers())

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const setUpBlock = async (blockSize: number, speaker: Speaker, onProjectChange = vi.fn()) => {
  const project = buildProject()
  const hook = renderHook(() => useSpinController(buildSource(project), () => project, onProjectChange, speaker))
  act(() => hook.result.current.dispatch({ type: 'setBlockSize', size: blockSize }))
  act(() => hook.result.current.dispatch({ type: 'setTempo', ms: 100 }))
  act(() => hook.result.current.dispatch({ type: 'next' }))
  await flush()
  act(() => hook.result.current.dispatch({ type: 'confirmColor' }))
  act(() => hook.result.current.dispatch({ type: 'next' }))
  await flush()
  return { hook, onProjectChange }
}

const buildShortProject = (): Project => {
  const project = buildProject()
  const sequence = project.result!.sequences[0]
  return {
    ...project,
    result: { ...project.result!, sequences: [{ ...sequence, steps: sequence.steps.slice(0, 1) }] },
  }
}

describe('useSpinController', () => {
  it('does not advance when a cancelled speech resolves after pause', async () => {
    const { speaker, pending } = buildControllableSpeaker()
    const { hook } = await setUpBlock(10, speaker)
    pending.splice(0, 1)
    for (let spoken = 0; spoken < 3; spoken++) {
      await act(async () => pending.shift()!.resolve())
      await act(async () => vi.advanceTimersByTimeAsync(100))
    }
    expect(hook.result.current.state.position).toBe(4)
    act(() => hook.result.current.dispatch({ type: 'pause' }))
    await act(async () => pending.shift()!.resolve())
    await act(async () => vi.advanceTimersByTimeAsync(1000))
    expect(hook.result.current.state.position).toBe(4)
    expect(speaker.cancel).toHaveBeenCalled()
  })

  it('persists progress under the sequences hash after every spoken step', async () => {
    const { speaker, pending } = buildControllableSpeaker()
    const { hook, onProjectChange } = await setUpBlock(5, speaker)
    pending.splice(0, 1)
    onProjectChange.mockClear()
    await act(async () => pending.shift()!.resolve())
    expect(onProjectChange).toHaveBeenCalledTimes(1)
    const [changes] = onProjectChange.mock.calls[0]
    expect(Object.keys(changes)).toEqual(['progressBySequencesHash'])
    expect(changes.progressBySequencesHash[sequencesHash]).toMatchObject({ position: 2, blockSize: 5 })
    expect(hook.result.current.state.position).toBe(2)
  })

  it('steps through a block at tempo speed when speech is unavailable', async () => {
    const speaker: Speaker = { available: false, germanVoice: false, speak: () => Promise.resolve(), cancel: () => {} }
    const { hook } = await setUpBlock(5, speaker)
    await act(async () => vi.advanceTimersByTimeAsync(150))
    expect(hook.result.current.state.position).toBe(3)
    await act(async () => vi.advanceTimersByTimeAsync(5 * 100))
    expect(hook.result.current.state.position).toBe(6)
    expect(hook.result.current.state.queue).toEqual([])
  })

  it('persists under the hash of the given source, not the latest project result', async () => {
    const { speaker, pending } = buildControllableSpeaker()
    const project = buildProject()
    const archivedSource = { ...buildSource(project), result: { ...project.result!, sequencesHash: 'archived-hash' } }
    const latest = { ...project, result: { ...project.result!, sequencesHash: 'newer-hash' } }
    const onProjectChange = vi.fn()
    const hook = renderHook(() => useSpinController(archivedSource, () => latest, onProjectChange, speaker))
    act(() => hook.result.current.dispatch({ type: 'toggleBookmark' }))
    await flush()
    expect(pending).toHaveLength(0)
    const [changes] = onProjectChange.mock.calls.at(-1)!
    expect(Object.keys(changes.progressBySequencesHash)).toEqual(['archived-hash'])
  })

  it('skips persisting when the latest project is missing or a different project', async () => {
    const { speaker } = buildControllableSpeaker()
    const project = buildProject()
    const onProjectChange = vi.fn()
    let latest: Project | undefined = undefined
    const hook = renderHook(() => useSpinController(buildSource(project), () => latest as Project | undefined, onProjectChange, speaker))
    act(() => hook.result.current.dispatch({ type: 'setBlockSize', size: 5 }))
    expect(onProjectChange).not.toHaveBeenCalled()
    latest = { ...project, id: 'other-project' }
    act(() => hook.result.current.dispatch({ type: 'setBlockSize', size: 6 }))
    expect(onProjectChange).not.toHaveBeenCalled()
    latest = project
    act(() => hook.result.current.dispatch({ type: 'setBlockSize', size: 7 }))
    expect(onProjectChange).toHaveBeenCalledTimes(1)
  })

  it('skips the debounced tempo flush on unmount when the project is gone', async () => {
    const { speaker } = buildControllableSpeaker()
    const project = buildProject()
    const onProjectChange = vi.fn()
    const hook = renderHook(() => useSpinController(buildSource(project), () => undefined, onProjectChange, speaker))
    act(() => hook.result.current.dispatch({ type: 'setTempo', ms: 500 }))
    expect(() => hook.unmount()).not.toThrow()
    expect(onProjectChange).not.toHaveBeenCalled()
  })

  it('announces the end once when the last step is spoken', async () => {
    const { speaker, pending } = buildControllableSpeaker()
    const project = buildShortProject()
    const hook = renderHook(() => useSpinController(buildSource(project), () => project, vi.fn(), speaker))
    act(() => hook.result.current.dispatch({ type: 'next' }))
    await flush()
    act(() => hook.result.current.dispatch({ type: 'confirmColor' }))
    act(() => hook.result.current.dispatch({ type: 'next' }))
    await flush()
    const wrapSpeech = pending.find((entry) => entry.text.startsWith('30'))!
    await act(async () => wrapSpeech.resolve())
    expect(hook.result.current.state.position).toBe(2)
    expect(pending.filter((entry) => entry.text === 'Rot fertig. Alle Farben gespannt.')).toHaveLength(1)
  })

  it('does not announce the end when reopened at the end', async () => {
    const { speaker, pending } = buildControllableSpeaker()
    const project = {
      ...buildShortProject(),
      progressBySequencesHash: { [sequencesHash]: { position: 2, bookmarks: [], blockSize: 1, tempoMs: 800 } },
    }
    const hook = renderHook(() => useSpinController(buildSource(project), () => project, vi.fn(), speaker))
    await flush()
    expect(hook.result.current.state.position).toBe(2)
    expect(pending).toHaveLength(0)
  })
})
