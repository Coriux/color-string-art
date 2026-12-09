import { describe, expect, it } from 'vitest'
import type { LayerSequence, Thread } from '../../src/engine/types.ts'
import type { PinNumbering } from '../../src/domain/pinNumbering.ts'
import { announce, buildSpinSteps, type SpinStep } from '../../src/domain/spinSteps.ts'

const defaultNumbering: PinNumbering = { pinZeroIndex: 0, direction: 'cw', firstLabel: 0 }

const thread = (name: string): Thread => ({ id: name.toLowerCase(), name, hex: '#000000' })

describe('buildSpinSteps with missing threads', () => {
  it('uses a placeholder name instead of throwing', () => {
    const sequences: LayerSequence[] = [
      { start: { pin: 1, direction: 'cw' }, steps: [{ pin: 3, direction: 'cw' }] },
      { start: { pin: 2, direction: 'cw' }, steps: [{ pin: 4, direction: 'cw' }] },
    ]
    const steps = buildSpinSteps(sequences, [thread('Rot')], defaultNumbering, 288)
    expect(steps[2]).toMatchObject({ kind: 'colorStart', threadName: 'Farbe 2', previousThreadName: 'Rot' })
  })
})

describe('buildSpinSteps', () => {
  it('starts every non empty layer with a colorStart and wraps the steps', () => {
    const sequences: LayerSequence[] = [
      { start: { pin: 12, direction: 'cw' }, steps: [{ pin: 20, direction: 'cw' }, { pin: 30, direction: 'ccw' }] },
      { start: { pin: 143, direction: 'cw' }, steps: [{ pin: 5, direction: 'cw' }] },
    ]
    const steps = buildSpinSteps(sequences, [thread('Türkis'), thread('Orange')], defaultNumbering, 288)
    expect(steps).toEqual([
      { kind: 'colorStart', layer: 0, threadName: 'Türkis', startPinLabel: 12 },
      { kind: 'wrap', layer: 0, indexInLayer: 1, totalInLayer: 2, pinLabel: 20, direction: 'cw' },
      { kind: 'wrap', layer: 0, indexInLayer: 2, totalInLayer: 2, pinLabel: 30, direction: 'ccw' },
      { kind: 'colorStart', layer: 1, threadName: 'Orange', previousThreadName: 'Türkis', startPinLabel: 143 },
      { kind: 'wrap', layer: 1, indexInLayer: 1, totalInLayer: 1, pinLabel: 5, direction: 'cw' },
    ])
  })

  it('skips layers without steps and refers to the last non empty layer', () => {
    const sequences: LayerSequence[] = [
      { start: { pin: 1, direction: 'cw' }, steps: [] },
      { start: { pin: 2, direction: 'cw' }, steps: [{ pin: 3, direction: 'cw' }] },
      { start: { pin: 4, direction: 'cw' }, steps: [] },
      { start: { pin: 6, direction: 'cw' }, steps: [{ pin: 7, direction: 'cw' }] },
    ]
    const steps = buildSpinSteps(sequences, [thread('A'), thread('B'), thread('C'), thread('D')], defaultNumbering, 288)
    const starts = steps.filter((step) => step.kind === 'colorStart')
    expect(starts).toEqual([
      { kind: 'colorStart', layer: 1, threadName: 'B', startPinLabel: 2 },
      { kind: 'colorStart', layer: 3, threadName: 'D', previousThreadName: 'B', startPinLabel: 6 },
    ])
    expect(steps.some((step) => step.layer === 0 || step.layer === 2)).toBe(false)
  })

  it('maps pins through the numbering but keeps the physical wrap direction', () => {
    const numbering: PinNumbering = { pinZeroIndex: 10, direction: 'ccw', firstLabel: 1 }
    const sequences: LayerSequence[] = [
      { start: { pin: 10, direction: 'cw' }, steps: [{ pin: 11, direction: 'cw' }] },
    ]
    expect(buildSpinSteps(sequences, [thread('A')], numbering, 288)).toEqual([
      { kind: 'colorStart', layer: 0, threadName: 'A', startPinLabel: 1 },
      { kind: 'wrap', layer: 0, indexInLayer: 1, totalInLayer: 1, pinLabel: 288, direction: 'cw' },
    ])
  })
})

describe('announce', () => {
  const wrap = (direction: 'cw' | 'ccw'): SpinStep => ({
    kind: 'wrap', layer: 0, indexInLayer: 1, totalInLayer: 5, pinLabel: 143, direction,
  })

  it('announces wraps in long style', () => {
    expect(announce(wrap('cw'), 'long')).toBe('143, im Uhrzeigersinn')
    expect(announce(wrap('ccw'), 'long')).toBe('143, gegen den Uhrzeigersinn')
  })

  it('announces wraps in short style', () => {
    expect(announce(wrap('cw'), 'short')).toBe('143 mit')
    expect(announce(wrap('ccw'), 'short')).toBe('143 gegen')
  })

  it('announces the first color start', () => {
    const step: SpinStep = { kind: 'colorStart', layer: 0, threadName: 'Türkis', startPinLabel: 12 }
    expect(announce(step, 'long')).toBe('Türkis. Start bei Pin 12.')
    expect(announce(step, 'short')).toBe('Türkis. Start bei Pin 12.')
  })

  it('announces a following color start with the finished color', () => {
    const step: SpinStep = {
      kind: 'colorStart', layer: 1, threadName: 'Schwarz', previousThreadName: 'Orange', startPinLabel: 143,
    }
    expect(announce(step, 'long')).toBe('Orange fertig. Jetzt Schwarz, Start bei Pin 143.')
    expect(announce(step, 'short')).toBe('Orange fertig. Jetzt Schwarz, Start bei Pin 143.')
  })
})
