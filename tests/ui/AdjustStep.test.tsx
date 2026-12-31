// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AdjustStep } from '../../src/ui/AdjustStep.tsx'
import { neutralAdjustments } from '../../src/domain/imageAdjustments.ts'
import type { ImageAdjustments } from '../../src/domain/imageAdjustments.ts'

afterEach(cleanup)

const resolution = 4

const renderStep = (adjustments: ImageAdjustments, onAdjustmentsChange = vi.fn()) => {
  render(
    <AdjustStep
      target={new Float32Array(resolution * resolution * 3).fill(0.5)}
      resolution={resolution}
      adjustments={adjustments}
      onAdjustmentsChange={onAdjustmentsChange}
    />,
  )
  return onAdjustmentsChange
}

const switchedOn = { ...neutralAdjustments, enabled: true }

describe('AdjustStep', () => {
  it('shows before and after previews', () => {
    renderStep(neutralAdjustments)
    expect(screen.getByLabelText('Before')).toBeTruthy()
    expect(screen.getByLabelText('After')).toBeTruthy()
  })

  it('switches adjustments on and keeps the slider values', () => {
    const onChange = renderStep({ ...neutralAdjustments, contrast: 30 })
    fireEvent.click(screen.getByRole('switch', { name: 'Enable adjustments' }))
    expect(onChange).toHaveBeenCalledWith({ ...neutralAdjustments, contrast: 30, enabled: true })
  })

  it('disables the sliders while switched off', () => {
    renderStep(neutralAdjustments)
    expect((screen.getByLabelText('White point') as HTMLInputElement).disabled).toBe(true)
  })

  it('shows helper texts for white point, saturation and contrast', () => {
    renderStep(switchedOn)
    expect(screen.getByText('Turns light backgrounds into free cardboard')).toBeTruthy()
    expect(screen.getByText('Stronger thread colors')).toBeTruthy()
    expect(screen.getByText('Clearer separation of light and dark')).toBeTruthy()
  })

  it('changes a slider and shows its numeric value', () => {
    const onChange = renderStep({ ...switchedOn, whitePoint: 85 })
    expect(screen.getByText('85 %')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Saturation'), { target: { value: '40' } })
    expect(onChange).toHaveBeenCalledWith({ ...switchedOn, whitePoint: 85, saturation: 40 })
  })

  it('keeps the black point below the white point', () => {
    const onChange = renderStep({ ...switchedOn, whitePoint: 55 })
    fireEvent.change(screen.getByLabelText('Black point'), { target: { value: '50' } })
    expect(onChange.mock.calls[0][0].blackPoint).toBeLessThan(45)
  })

  it('resets a single slider and all sliders', () => {
    const onChange = renderStep({ ...switchedOn, contrast: 40, saturation: 20 })
    fireEvent.click(screen.getByRole('button', { name: 'Reset Contrast' }))
    expect(onChange).toHaveBeenLastCalledWith({ ...switchedOn, contrast: 0, saturation: 20 })
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }))
    expect(onChange).toHaveBeenLastCalledWith(switchedOn)
  })
})
