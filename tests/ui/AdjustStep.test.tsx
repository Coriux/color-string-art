// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AdjustStep } from '../../src/ui/AdjustStep.tsx'
import { neutralAdjustments } from '../../src/domain/imageAdjustments.ts'
import type { ImageAdjustments } from '../../src/domain/imageAdjustments.ts'
import { defaultPortraitPrep } from '../../src/domain/portraitPrep.ts'
import type { PortraitPanel } from '../../src/ui/AdjustStep.tsx'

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

describe('AdjustStep portrait prep', () => {
  const portraitPanel = (enabled: boolean): PortraitPanel => ({
    card: {
      settings: { ...defaultPortraitPrep, enabled },
      hasMask: true,
      subjectMissing: false,
      support: { supported: true },
      modelCached: true,
      detection: { status: 'idle' },
      isPreparing: false,
      onEnable: vi.fn(),
      onSettingsChange: vi.fn(),
      onDetectAgain: vi.fn(),
      onCancelDetection: vi.fn(),
      onRemoveModel: vi.fn(),
    },
    preparedTarget: new Float32Array(resolution * resolution * 3).fill(0.2),
    correction: {
      mask: { width: 4, height: 4, values: new Uint8ClampedArray(16) },
      sourceWidth: 4,
      sourceHeight: 4,
      crop: { left: 0, top: 0, size: 4 },
      onMaskChange: vi.fn(),
    },
  })

  const renderWithPortrait = (panel: PortraitPanel) =>
    render(
      <AdjustStep
        target={new Float32Array(resolution * resolution * 3).fill(0.5)}
        resolution={resolution}
        adjustments={neutralAdjustments}
        onAdjustmentsChange={vi.fn()}
        portrait={panel}
      />,
    )

  it('shows the portrait prep card above the adjustments', () => {
    renderWithPortrait(portraitPanel(false))
    const prepSwitch = screen.getByRole('switch', { name: 'Portrait prep' })
    const adjustSwitch = screen.getByRole('switch', { name: 'Enable adjustments' })
    expect(prepSwitch.compareDocumentPosition(adjustSwitch) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('replaces the before image with the subject brush while correcting', () => {
    renderWithPortrait(portraitPanel(true))
    fireEvent.click(screen.getByRole('button', { name: 'Correct subject' }))
    expect(screen.getByLabelText('Correct subject')).toBeTruthy()
    expect(screen.queryByLabelText('Before')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Done correcting' }))
    expect(screen.getByLabelText('Before')).toBeTruthy()
  })
})
