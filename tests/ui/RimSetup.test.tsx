// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { RimSetup } from '../../src/ui/RimSetup.tsx'
import { defaultPinNumbering } from '../../src/domain/pinNumbering.ts'
import type { FrameConfig } from '../../src/engine/types.ts'

const frame: FrameConfig = {
  pinCount: 288,
  hoopDiameterMm: 630,
  nailDiameterMm: 1.5,
  threadDiameterMm: 0.22,
  minPinGap: 20,
  simResolution: 400,
}

afterEach(cleanup)

describe('RimSetup', () => {
  it('sets the pin zero index when a pin dot is clicked', () => {
    const onNumberingChange = vi.fn()
    render(
      <RimSetup
        frame={frame}
        numbering={defaultPinNumbering}
        onFrameChange={vi.fn()}
        onNumberingChange={onNumberingChange}
      />,
    )
    fireEvent.click(screen.getByTestId('pin-10'))
    expect(onNumberingChange).toHaveBeenCalledWith({ ...defaultPinNumbering, pinZeroIndex: 10 })
  })

  it('labels every tenth displayed number relative to the pin zero index', () => {
    render(
      <RimSetup
        frame={frame}
        numbering={{ ...defaultPinNumbering, pinZeroIndex: 10 }}
        onFrameChange={vi.fn()}
        onNumberingChange={vi.fn()}
      />,
    )
    expect(screen.getByTestId('pin-label-10').textContent).toBe('0')
    expect(screen.getByTestId('pin-label-20').textContent).toBe('10')
  })
})
