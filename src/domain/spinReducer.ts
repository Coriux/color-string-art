import type { SpinProgress } from './project.ts'
import { announce, type SpinStep } from './spinSteps.ts'

export interface SpinState {
  position: number
  queue: number[]
  awaitingColorConfirm: boolean
  bookmarks: number[]
  blockSize: number
  tempoMs: number
}

export type SpinAction =
  | { type: 'next' }
  | { type: 'stepSpoken' }
  | { type: 'pause' }
  | { type: 'back' }
  | { type: 'confirmColor' }
  | { type: 'toggleBookmark' }
  | { type: 'jumpTo'; position: number }
  | { type: 'setBlockSize'; size: number }
  | { type: 'setTempo'; ms: number }

export interface SpinResult {
  state: SpinState
  utterances: string[]
}

export const initialSpinState: SpinState = {
  position: 0,
  queue: [],
  awaitingColorConfirm: false,
  bookmarks: [],
  blockSize: 1,
  tempoMs: 1200,
}

const finiteOr = (value: number, fallback: number): number => (Number.isFinite(value) ? value : fallback)

const unchanged = (state: SpinState): SpinResult => ({ state, utterances: [] })

const repeatLastSpoken = (state: SpinState, steps: SpinStep[]): SpinResult => ({
  state,
  utterances: state.position > 0 ? [announce(steps[state.position - 1], 'long')] : [],
})

const planNext = (state: SpinState, steps: SpinStep[]): SpinResult => {
  const upcoming = steps[state.position]
  if (state.awaitingColorConfirm) return { state, utterances: [announce(upcoming, 'long')] }
  if (state.queue.length > 0 || upcoming === undefined) return unchanged(state)
  if (upcoming.kind === 'colorStart') {
    return { state: { ...state, awaitingColorConfirm: true, queue: [] }, utterances: [announce(upcoming, 'long')] }
  }
  const queue: number[] = []
  while (queue.length < state.blockSize && steps[state.position + queue.length]?.kind === 'wrap') {
    queue.push(state.position + queue.length)
  }
  const style = state.blockSize === 1 ? 'long' : 'short'
  return { state: { ...state, queue }, utterances: queue.map((index) => announce(steps[index], style)) }
}

const toggleBookmark = (bookmarks: number[], position: number): number[] =>
  bookmarks.includes(position)
    ? bookmarks.filter((bookmark) => bookmark !== position)
    : [...bookmarks, position].sort((left, right) => left - right)

export const spinReducer = (state: SpinState, action: SpinAction, steps: SpinStep[]): SpinResult => {
  switch (action.type) {
    case 'next':
      return planNext(state, steps)
    case 'stepSpoken':
      return state.queue.length > 0 ? unchanged({ ...state, position: state.position + 1, queue: state.queue.slice(1) }) : unchanged(state)
    case 'confirmColor':
      return state.awaitingColorConfirm ? unchanged({ ...state, position: state.position + 1, awaitingColorConfirm: false }) : unchanged(state)
    case 'pause':
      return unchanged({ ...state, queue: [] })
    case 'back':
      return repeatLastSpoken({ ...state, queue: [], awaitingColorConfirm: false, position: Math.max(0, state.position - 1) }, steps)
    case 'toggleBookmark':
      return unchanged({ ...state, bookmarks: toggleBookmark(state.bookmarks, state.position) })
    case 'jumpTo': {
      const position = Math.min(Math.max(0, Math.trunc(finiteOr(action.position, state.position))), steps.length)
      return repeatLastSpoken({ ...state, queue: [], awaitingColorConfirm: false, position }, steps)
    }
    case 'setBlockSize':
      return unchanged({ ...state, blockSize: Math.max(1, Math.trunc(finiteOr(action.size, state.blockSize))) })
    case 'setTempo':
      return unchanged({ ...state, tempoMs: Math.max(0, finiteOr(action.ms, state.tempoMs)) })
  }
}

export const toProgress = (state: SpinState): SpinProgress => ({
  position: state.position,
  bookmarks: state.bookmarks,
  blockSize: state.blockSize,
  tempoMs: state.tempoMs,
})

export const fromProgress = (progress: SpinProgress): SpinState => ({
  ...initialSpinState,
  position: progress.position,
  bookmarks: progress.bookmarks,
  blockSize: progress.blockSize,
  tempoMs: progress.tempoMs,
})
