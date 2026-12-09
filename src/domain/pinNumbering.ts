export interface PinNumbering {
  pinZeroIndex: number
  direction: 'cw' | 'ccw'
  firstLabel: 0 | 1
}

export const defaultPinNumbering: PinNumbering = { pinZeroIndex: 0, direction: 'cw', firstLabel: 0 }

const positiveModulo = (value: number, modulus: number): number => ((value % modulus) + modulus) % modulus

export const pinLabel = (index: number, numbering: PinNumbering, pinCount: number): number => {
  const offset = numbering.direction === 'cw' ? index - numbering.pinZeroIndex : numbering.pinZeroIndex - index
  return positiveModulo(offset, pinCount) + numbering.firstLabel
}
