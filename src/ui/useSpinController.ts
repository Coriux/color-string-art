import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildSpinSteps } from '../domain/spinSteps.ts'
import type { SpinStep } from '../domain/spinSteps.ts'
import { fromProgress, initialSpinState, spinReducer, toProgress } from '../domain/spinReducer.ts'
import type { SpinAction, SpinState } from '../domain/spinReducer.ts'
import type { Project } from '../domain/project.ts'
import type { Speaker } from '../platform/speaker.ts'

export interface SpinController {
  state: SpinState
  steps: SpinStep[]
  dispatch: (action: SpinAction) => void
}

const cancellingActions: SpinAction['type'][] = ['pause', 'back', 'jumpTo', 'confirmColor']
const tempoPersistDelayMs = 300
const persistingActions: SpinAction['type'][] = [
  'stepSpoken',
  'confirmColor',
  'toggleBookmark',
  'jumpTo',
  'back',
  'setBlockSize',
]

export function useSpinController(
  project: Project,
  getLatestProject: () => Project,
  onProjectChange: (changes: Partial<Project>) => void,
  speaker: Speaker,
): SpinController {
  const sequencesHash = project.result?.sequencesHash
  const steps = useMemo(
    () =>
      project.result
        ? buildSpinSteps(project.result.sequences, project.threads, project.numbering, project.frame.pinCount)
        : [],
    [project.result, project.threads, project.numbering, project.frame.pinCount],
  )

  const savedProgress = sequencesHash === undefined ? undefined : project.progressBySequencesHash[sequencesHash]
  const stateRef = useRef<SpinState>(savedProgress ? fromProgress(savedProgress) : initialSpinState)
  const [state, setState] = useState<SpinState>(stateRef.current)
  const stepsRef = useRef(steps)
  stepsRef.current = steps
  const getLatestProjectRef = useRef(getLatestProject)
  getLatestProjectRef.current = getLatestProject
  const speakerRef = useRef(speaker)
  speakerRef.current = speaker
  const onProjectChangeRef = useRef(onProjectChange)
  onProjectChangeRef.current = onProjectChange
  const tempoPersistTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const generationRef = useRef(0)
  const tempoTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const persist = useCallback(() => {
    clearTimeout(tempoPersistTimerRef.current)
    tempoPersistTimerRef.current = undefined
    const latest = getLatestProjectRef.current()
    const hash = latest.result?.sequencesHash
    if (hash === undefined) return
    onProjectChangeRef.current({
      progressBySequencesHash: { ...latest.progressBySequencesHash, [hash]: toProgress(stateRef.current) },
    })
  }, [])

  const cancelPlayback = useCallback(() => {
    generationRef.current += 1
    clearTimeout(tempoTimerRef.current)
    tempoTimerRef.current = undefined
    speakerRef.current.cancel()
  }, [])

  const apply = useCallback(
    (action: SpinAction): string[] => {
      const result = spinReducer(stateRef.current, action, stepsRef.current)
      stateRef.current = result.state
      setState(result.state)
      if (persistingActions.includes(action.type)) persist()
      else if (action.type === 'setTempo') {
        clearTimeout(tempoPersistTimerRef.current)
        tempoPersistTimerRef.current = setTimeout(persist, tempoPersistDelayMs)
      }
      return result.utterances
    },
    [persist],
  )

  const waitForTempo = useCallback(
    () =>
      new Promise<void>((resolve) => {
        tempoTimerRef.current = setTimeout(resolve, stateRef.current.tempoMs)
      }),
    [],
  )

  const playQueue = useCallback(
    async (utterances: string[], generation: number) => {
      for (let index = 0; index < utterances.length; index++) {
        await speakerRef.current.speak(utterances[index])
        if (generation !== generationRef.current) return
        apply({ type: 'stepSpoken' })
        if (index < utterances.length - 1) {
          await waitForTempo()
          if (generation !== generationRef.current) return
        }
      }
    },
    [apply, waitForTempo],
  )

  const playPlain = useCallback(async (utterances: string[], generation: number) => {
    for (const utterance of utterances) {
      await speakerRef.current.speak(utterance)
      if (generation !== generationRef.current) return
    }
  }, [])

  const dispatch = useCallback(
    (action: SpinAction) => {
      if (action.type === 'stepSpoken') {
        apply(action)
        return
      }
      const mustCancel = cancellingActions.includes(action.type)
      const utterances = apply(action)
      const startsPlayback = utterances.length > 0
      if (mustCancel || (action.type === 'next' && startsPlayback)) cancelPlayback()
      if (!startsPlayback) return
      const generation = generationRef.current
      if (action.type === 'next' && stateRef.current.queue.length > 0) void playQueue(utterances, generation)
      else void playPlain(utterances, generation)
    },
    [apply, cancelPlayback, playPlain, playQueue],
  )

  useEffect(
    () => () => {
      generationRef.current += 1
      clearTimeout(tempoTimerRef.current)
      if (tempoPersistTimerRef.current !== undefined) persist()
      speakerRef.current.cancel()
    },
    [persist],
  )

  return { state, steps, dispatch }
}
