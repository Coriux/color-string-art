import { describe, expect, it } from 'vitest'
import { announce, type SpinStep } from '../../src/domain/spinSteps.ts'
import { fromProgress, initialSpinState, spinReducer, toProgress, type SpinAction, type SpinState } from '../../src/domain/spinReducer.ts'

const colorStart = (layer: number, threadName: string): SpinStep => ({ kind: 'colorStart', layer, threadName, startPinLabel: 1 })
const wrap = (pinLabel: number, indexInLayer: number): SpinStep => ({
  kind: 'wrap',
  layer: 0,
  indexInLayer,
  totalInLayer: 12,
  pinLabel,
  direction: 'cw',
})

const wrapSteps = (count: number): SpinStep[] => Array.from({ length: count }, (_, index) => wrap(index + 10, index + 1))

const run = (state: SpinState, steps: SpinStep[], ...actions: SpinAction[]): SpinState =>
  actions.reduce((current, action) => spinReducer(current, action, steps).state, state)

describe('spinReducer', () => {
  it('next with blockSize 1 queues one wrap step; stepSpoken advances position', () => {
    const steps = wrapSteps(3)
    const first = spinReducer(initialSpinState, { type: 'next' }, steps)
    expect(first.state.queue).toEqual([0])
    expect(first.state.position).toBe(0)
    expect(first.utterances).toEqual([announce(steps[0], 'long')])
    const spoken = spinReducer(first.state, { type: 'stepSpoken' }, steps)
    expect(spoken.state.position).toBe(1)
    expect(spoken.state.queue).toEqual([])
  })

  it('next with blockSize 10 queues up to 10 but never crosses a colorStart', () => {
    const steps = [...wrapSteps(4), colorStart(1, 'Rot'), ...wrapSteps(4)]
    const state = { ...initialSpinState, blockSize: 10 }
    const result = spinReducer(state, { type: 'next' }, steps)
    expect(result.state.queue).toEqual([0, 1, 2, 3])
    expect(result.utterances).toEqual(steps.slice(0, 4).map((step) => announce(step, 'short')))
  })

  it('caps the block at blockSize and announces short in block mode', () => {
    const steps = wrapSteps(20)
    const result = spinReducer({ ...initialSpinState, blockSize: 5 }, { type: 'next' }, steps)
    expect(result.state.queue).toEqual([0, 1, 2, 3, 4])
    expect(result.utterances[0]).toBe(announce(steps[0], 'short'))
  })

  it('ignores next while a queue is pending and at the end', () => {
    const steps = wrapSteps(2)
    const queued = spinReducer(initialSpinState, { type: 'next' }, steps).state
    expect(spinReducer(queued, { type: 'next' }, steps)).toEqual({ state: queued, utterances: [] })
    const finished = { ...initialSpinState, position: 2 }
    expect(spinReducer(finished, { type: 'next' }, steps)).toEqual({ state: finished, utterances: [] })
  })

  it('next on colorStart announces it and waits; confirmColor advances past it; next while waiting repeats the announcement', () => {
    const steps = [colorStart(0, 'Rot'), ...wrapSteps(2)]
    const waiting = spinReducer(initialSpinState, { type: 'next' }, steps)
    expect(waiting.state.awaitingColorConfirm).toBe(true)
    expect(waiting.state.position).toBe(0)
    expect(waiting.state.queue).toEqual([])
    expect(waiting.utterances).toEqual([announce(steps[0], 'long')])
    const repeated = spinReducer(waiting.state, { type: 'next' }, steps)
    expect(repeated.state).toEqual(waiting.state)
    expect(repeated.utterances).toEqual([announce(steps[0], 'long')])
    const confirmed = spinReducer(waiting.state, { type: 'confirmColor' }, steps)
    expect(confirmed.state.position).toBe(1)
    expect(confirmed.state.awaitingColorConfirm).toBe(false)
    expect(confirmed.utterances).toEqual([])
  })

  it('confirmColor is a no-op when not waiting', () => {
    const result = spinReducer(initialSpinState, { type: 'confirmColor' }, wrapSteps(2))
    expect(result.state).toEqual(initialSpinState)
  })

  it('pause clears queue; position stays at last spoken step', () => {
    const steps = wrapSteps(10)
    const queued = spinReducer({ ...initialSpinState, blockSize: 5 }, { type: 'next' }, steps).state
    const midBlock = run(queued, steps, { type: 'stepSpoken' }, { type: 'stepSpoken' })
    const paused = spinReducer(midBlock, { type: 'pause' }, steps)
    expect(paused.state.queue).toEqual([])
    expect(paused.state.position).toBe(2)
    expect(paused.utterances).toEqual([])
  })

  it('back after three steps: position 2, speaks announcement of steps[1] in long style', () => {
    const steps = wrapSteps(5)
    const state = { ...initialSpinState, position: 3 }
    const result = spinReducer(state, { type: 'back' }, steps)
    expect(result.state.position).toBe(2)
    expect(result.utterances).toEqual([announce(steps[1], 'long')])
  })

  it('back at position 1 or 0 resets to 0 with nothing to say and clears waiting', () => {
    const steps = wrapSteps(5)
    const atOne = spinReducer({ ...initialSpinState, position: 1, awaitingColorConfirm: true }, { type: 'back' }, steps)
    expect(atOne.state).toMatchObject({ position: 0, queue: [], awaitingColorConfirm: false })
    expect(atOne.utterances).toEqual([])
  })

  it('toggleBookmark adds/removes current position; jumpTo restores', () => {
    const steps = wrapSteps(10)
    const bookmarked = run({ ...initialSpinState, position: 7 }, steps, { type: 'toggleBookmark' })
    expect(bookmarked.bookmarks).toEqual([7])
    const sorted = run({ ...bookmarked, position: 3 }, steps, { type: 'toggleBookmark' })
    expect(sorted.bookmarks).toEqual([3, 7])
    const removed = run({ ...sorted, position: 7 }, steps, { type: 'toggleBookmark' })
    expect(removed.bookmarks).toEqual([3])
    const jumped = spinReducer({ ...initialSpinState, position: 1 }, { type: 'jumpTo', position: 7 }, steps)
    expect(jumped.state.position).toBe(7)
    expect(jumped.utterances).toEqual([announce(steps[6], 'long')])
  })

  it('jumpTo clamps, clears queue and waiting', () => {
    const steps = wrapSteps(4)
    const state = { ...initialSpinState, queue: [0], awaitingColorConfirm: true }
    const beyond = spinReducer(state, { type: 'jumpTo', position: 99 }, steps)
    expect(beyond.state).toMatchObject({ position: 4, queue: [], awaitingColorConfirm: false })
    const before = spinReducer(state, { type: 'jumpTo', position: -3 }, steps)
    expect(before.state.position).toBe(0)
    expect(before.utterances).toEqual([])
  })

  it('clamps block size and tempo', () => {
    const steps = wrapSteps(2)
    expect(run(initialSpinState, steps, { type: 'setBlockSize', size: 0 }).blockSize).toBe(1)
    expect(run(initialSpinState, steps, { type: 'setBlockSize', size: 7.8 }).blockSize).toBe(7)
    expect(run(initialSpinState, steps, { type: 'setTempo', ms: -5 }).tempoMs).toBe(0)
    expect(run(initialSpinState, steps, { type: 'setTempo', ms: 800 }).tempoMs).toBe(800)
  })

  it('does not mutate the input state', () => {
    const steps = wrapSteps(4)
    const state: SpinState = { ...initialSpinState, bookmarks: [2], position: 1 }
    const snapshot = structuredClone(state)
    spinReducer(state, { type: 'toggleBookmark' }, steps)
    spinReducer(state, { type: 'next' }, steps)
    expect(state).toEqual(snapshot)
  })

  it('toProgress/fromProgress round trip restores position mid-block as last spoken', () => {
    const steps = [...wrapSteps(6)]
    const queued = spinReducer({ ...initialSpinState, blockSize: 5, bookmarks: [2] }, { type: 'next' }, steps).state
    const midBlock = run(queued, steps, { type: 'stepSpoken' }, { type: 'stepSpoken' })
    const restored = fromProgress(toProgress(midBlock))
    expect(restored.position).toBe(2)
    expect(restored.queue).toEqual([])
    expect(restored.awaitingColorConfirm).toBe(false)
    expect(restored.bookmarks).toEqual([2])
    expect(restored.blockSize).toBe(5)
    const resumed = spinReducer(restored, { type: 'next' }, steps)
    expect(resumed.state.queue[0]).toBe(2)
  })

  it('restoring before an unconfirmed colorStart announces it again', () => {
    const steps = [...wrapSteps(2), colorStart(1, 'Blau'), ...wrapSteps(2)]
    const waiting = run({ ...initialSpinState, position: 2 }, steps, { type: 'next' })
    expect(waiting.awaitingColorConfirm).toBe(true)
    const restored = fromProgress(toProgress(waiting))
    const result = spinReducer(restored, { type: 'next' }, steps)
    expect(result.utterances).toEqual([announce(steps[2], 'long')])
    expect(result.state.awaitingColorConfirm).toBe(true)
  })

  it('ignores NaN input for jumpTo, setBlockSize and setTempo', () => {
    const steps = wrapSteps(4)
    const state: SpinState = { ...initialSpinState, position: 2, blockSize: 3, tempoMs: 900 }
    expect(spinReducer(state, { type: 'jumpTo', position: Number.NaN }, steps).state.position).toBe(2)
    expect(spinReducer(state, { type: 'setBlockSize', size: Number.NaN }, steps).state.blockSize).toBe(3)
    expect(spinReducer(state, { type: 'setTempo', ms: Number.NaN }, steps).state.tempoMs).toBe(900)
  })
})
