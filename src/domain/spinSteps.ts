import type { LayerSequence, Thread, WrapDirection } from '../engine/types.ts'
import { pinLabel, type PinNumbering } from './pinNumbering.ts'

export type SpinStep =
  | { kind: 'colorStart'; layer: number; threadName: string; previousThreadName?: string; startPinLabel: number }
  | { kind: 'wrap'; layer: number; indexInLayer: number; totalInLayer: number; pinLabel: number; direction: WrapDirection }

export const layerName = (threads: Thread[], layer: number): string => threads[layer]?.name ?? `Farbe ${layer + 1}`

export const buildSpinSteps = (
  sequences: LayerSequence[],
  threads: Thread[],
  numbering: PinNumbering,
  pinCount: number,
): SpinStep[] => {
  const spinSteps: SpinStep[] = []
  let previousThreadName: string | undefined

  sequences.forEach((sequence, layer) => {
    if (sequence.steps.length === 0) return
    const threadName = layerName(threads, layer)
    spinSteps.push({
      kind: 'colorStart',
      layer,
      threadName,
      ...(previousThreadName !== undefined ? { previousThreadName } : {}),
      startPinLabel: pinLabel(sequence.start.pin, numbering, pinCount),
    })
    sequence.steps.forEach((step, position) => {
      spinSteps.push({
        kind: 'wrap',
        layer,
        indexInLayer: position + 1,
        totalInLayer: sequence.steps.length,
        pinLabel: pinLabel(step.pin, numbering, pinCount),
        direction: step.direction,
      })
    })
    previousThreadName = threadName
  })

  return spinSteps
}

export const announce = (step: SpinStep, style: 'long' | 'short'): string => {
  if (step.kind === 'colorStart') {
    return step.previousThreadName === undefined
      ? `${step.threadName}. Start bei Pin ${step.startPinLabel}.`
      : `${step.previousThreadName} fertig. Jetzt ${step.threadName}, Start bei Pin ${step.startPinLabel}.`
  }
  if (style === 'long') {
    return `${step.pinLabel}, ${step.direction === 'cw' ? 'im Uhrzeigersinn' : 'gegen den Uhrzeigersinn'}`
  }
  return `${step.pinLabel} ${step.direction === 'cw' ? 'mit' : 'gegen'}`
}
