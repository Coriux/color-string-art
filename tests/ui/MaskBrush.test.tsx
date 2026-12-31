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
