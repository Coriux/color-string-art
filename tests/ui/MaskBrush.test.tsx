// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MaskBrush } from '../../src/ui/MaskBrush.tsx'
import { circleWeights } from '../../src/domain/imageInput.ts'

afterEach(cleanup)

const resolution = 8
const focusLabel = 'Focus mode – everything not marked Important counts as unimportant'
const focusHint = 'Mark your subject with Important first'

const renderBrush = (focusMode: boolean, initialWeights: Float32Array, onFocusModeChange = vi.fn()) => {
  render(
    <MaskBrush
      target={new Float32Array(resolution * resolution * 3)}
      resolution={resolution}
      initialWeights={initialWeights}
      focusMode={focusMode}
      onWeightsChange={vi.fn()}
      onFocusModeChange={onFocusModeChange}
    />,
  )
  return onFocusModeChange
}

describe('MaskBrush focus mode', () => {
  it('toggles focus mode through the switch', () => {
    const onFocusModeChange = renderBrush(false, circleWeights(resolution))
    fireEvent.click(screen.getByRole('switch', { name: focusLabel }))
    expect(onFocusModeChange).toHaveBeenCalledWith(true)
  })

  it('asks to mark the subject when focus mode is on and nothing is important', () => {
    renderBrush(true, circleWeights(resolution))
    expect(screen.getByText(focusHint)).toBeTruthy()
  })

  it('hides the hint once something is marked important or focus mode is off', () => {
    const weights = circleWeights(resolution)
    weights[4 * resolution + 4] = 4
    renderBrush(true, weights)
    expect(screen.queryByText(focusHint)).toBeNull()
    cleanup()
    renderBrush(false, circleWeights(resolution))
    expect(screen.queryByText(focusHint)).toBeNull()
  })
})

describe('MaskBrush painting', () => {
  it('paints the chosen weight where the pointer goes and reports it when the stroke ends', () => {
    const onWeightsChange = vi.fn()
    render(
      <MaskBrush
        target={new Float32Array(resolution * resolution * 3)}
        resolution={resolution}
        initialWeights={circleWeights(resolution)}
        focusMode={false}
        onWeightsChange={onWeightsChange}
        onFocusModeChange={vi.fn()}
      />,
    )
    const canvas = document.querySelector('canvas') as HTMLCanvasElement
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 80, height: 80, right: 80, bottom: 80, x: 0, y: 0, toJSON: () => ({}) })
    canvas.setPointerCapture = () => {}
    fireEvent.pointerDown(canvas, { button: 0, clientX: 45, clientY: 45, pointerId: 1 })
    fireEvent.pointerMove(canvas, { clientX: 45, clientY: 45, pointerId: 1 })
    expect(onWeightsChange).not.toHaveBeenCalled()
    fireEvent.pointerUp(canvas, { pointerId: 1 })
    const weights = onWeightsChange.mock.calls[0][0] as Float32Array
    expect(weights[4 * resolution + 4]).toBe(4)
    expect(weights[0]).toBe(0)
  })
})

describe('MaskBrush strokes', () => {
  const center = 4 * resolution + 4
  const buildBrush = (initialWeights: Float32Array, onWeightsChange: (weights: Float32Array, stroke: Uint8Array | null) => void) => (
    <MaskBrush
      target={new Float32Array(resolution * resolution * 3)}
      resolution={resolution}
      initialWeights={initialWeights}
      focusMode={false}
      onWeightsChange={onWeightsChange}
      onFocusModeChange={vi.fn()}
    />
  )
  const preparedCanvas = () => {
    const canvas = document.querySelector('canvas') as HTMLCanvasElement
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 80, height: 80, right: 80, bottom: 80, x: 0, y: 0, toJSON: () => ({}) })
    canvas.setPointerCapture = () => {}
    return canvas
  }

  it('reports the touched pixels even where the weight did not change, and a reset as no stroke', () => {
    const onWeightsChange = vi.fn()
    render(buildBrush(circleWeights(resolution).fill(4), onWeightsChange))
    const canvas = preparedCanvas()
    fireEvent.pointerDown(canvas, { button: 0, clientX: 45, clientY: 45, pointerId: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 1 })
    const stroke = onWeightsChange.mock.calls[0][1] as Uint8Array
    expect(stroke[center]).toBe(1)
    expect(stroke[0]).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }))
    expect(onWeightsChange.mock.calls[1][1]).toBeNull()
  })

  it('keeps a running stroke when new weights arrive from outside', () => {
    const onWeightsChange = vi.fn()
    const { rerender } = render(buildBrush(circleWeights(resolution), onWeightsChange))
    const canvas = preparedCanvas()
    fireEvent.click(screen.getByRole('button', { name: 'Unimportant' }))
    fireEvent.pointerDown(canvas, { button: 0, clientX: 45, clientY: 45, pointerId: 1 })
    rerender(buildBrush(circleWeights(resolution).fill(4), onWeightsChange))
    fireEvent.pointerUp(canvas, { pointerId: 1 })
    const weights = onWeightsChange.mock.calls[0][0] as Float32Array
    expect(weights[center]).toBe(0.25)
    expect(weights[0]).toBe(4)
  })
})
