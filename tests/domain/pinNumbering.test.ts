import { describe, expect, it } from 'vitest'
import { pinLabel, type PinNumbering } from '../../src/domain/pinNumbering.ts'

describe('pinLabel', () => {
  it('uses zero based clockwise numbering by default', () => {
    const numbering: PinNumbering = { pinZeroIndex: 0, direction: 'cw', firstLabel: 0 }
    expect(pinLabel(0, numbering, 288)).toBe(0)
    expect(pinLabel(287, numbering, 288)).toBe(287)
  })

  it('numbers clockwise from the painted pin zero index with first label 1', () => {
    const numbering: PinNumbering = { pinZeroIndex: 10, direction: 'cw', firstLabel: 1 }
    expect(pinLabel(10, numbering, 288)).toBe(1)
    expect(pinLabel(9, numbering, 288)).toBe(288)
  })

  it('numbers counter clockwise when the hoop is painted the other way round', () => {
    const numbering: PinNumbering = { pinZeroIndex: 10, direction: 'ccw', firstLabel: 1 }
    expect(pinLabel(10, numbering, 288)).toBe(1)
    expect(pinLabel(11, numbering, 288)).toBe(288)
    expect(pinLabel(9, numbering, 288)).toBe(2)
  })
})
