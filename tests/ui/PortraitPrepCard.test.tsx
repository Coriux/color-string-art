// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PortraitPrepCard } from '../../src/ui/PortraitPrepCard.tsx'
import type { PortraitPrepCardProps } from '../../src/ui/PortraitPrepCard.tsx'
import { defaultPortraitPrep, portraitPresets } from '../../src/domain/portraitPrep.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const switchName = 'Portrait prep'
const enabled = { ...defaultPortraitPrep, enabled: true }

const renderCard = (overrides: Partial<PortraitPrepCardProps> = {}) => {
  const props: PortraitPrepCardProps = {
    settings: defaultPortraitPrep,
    hasMask: false,
    subjectMissing: false,
    support: { supported: true },
    modelCached: false,
    detection: { status: 'idle' },
    isPreparing: false,
    correcting: false,
    correctionTool: 'add',
    brushRadius: 10,
    maximumBrushRadius: 100,
    onEnable: vi.fn(),
    onSettingsChange: vi.fn(),
    onDetectAgain: vi.fn(),
    onCancelDetection: vi.fn(),
    onRemoveModel: vi.fn(),
    onCorrectingChange: vi.fn(),
    onCorrectionToolChange: vi.fn(),
    onBrushRadiusChange: vi.fn(),
    ...overrides,
  }
  render(<PortraitPrepCard {...props} />)
  return props
}

describe('PortraitPrepCard switching on', () => {
  it('asks before the first model download and names its size', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const props = renderCard()
    fireEvent.click(screen.getByRole('switch', { name: switchName }))
    expect(confirm.mock.calls[0][0]).toMatch(/98 MB/)
    expect(props.onEnable).not.toHaveBeenCalled()
  })

  it('switches on after the download was confirmed', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const props = renderCard()
    fireEvent.click(screen.getByRole('switch', { name: switchName }))
    expect(props.onEnable).toHaveBeenCalledTimes(1)
  })

  it('does not ask when a subject mask exists or the model is already downloaded', () => {
    const confirm = vi.spyOn(window, 'confirm')
    const withMask = renderCard({ hasMask: true })
    fireEvent.click(screen.getByRole('switch', { name: switchName }))
    expect(withMask.onEnable).toHaveBeenCalledTimes(1)
    cleanup()
    const cached = renderCard({ modelCached: true })
    fireEvent.click(screen.getByRole('switch', { name: switchName }))
    expect(cached.onEnable).toHaveBeenCalledTimes(1)
    expect(confirm).not.toHaveBeenCalled()
  })

  it('switches off through the same switch', () => {
    const props = renderCard({ settings: enabled, hasMask: true })
    fireEvent.click(screen.getByRole('switch', { name: switchName }))
    expect(props.onSettingsChange).toHaveBeenCalledWith({ ...enabled, enabled: false })
  })

  it('can still be switched off on a phone when it was saved switched on without a subject', () => {
    const props = renderCard({ settings: enabled, support: { supported: false, reason: 'mobile' } })
    const portraitSwitch = screen.getByRole('switch', { name: switchName }) as HTMLInputElement
    expect(portraitSwitch.disabled).toBe(false)
    fireEvent.click(portraitSwitch)
    expect(props.onSettingsChange).toHaveBeenCalledWith({ ...enabled, enabled: false })
  })

  it('explains that phones cannot detect the subject and keeps the switch off', () => {
    renderCard({ support: { supported: false, reason: 'mobile' } })
    expect(screen.getByText(/needs a desktop computer/i)).toBeTruthy()
    expect((screen.getByRole('switch', { name: switchName }) as HTMLInputElement).disabled).toBe(true)
  })

  it('still allows a transparent PNG on a phone', () => {
    renderCard({ support: { supported: false, reason: 'mobile' }, hasMask: true })
    expect((screen.getByRole('switch', { name: switchName }) as HTMLInputElement).disabled).toBe(false)
  })
})

describe('PortraitPrepCard detection', () => {
  it('shows the download progress and can cancel', () => {
    const props = renderCard({ settings: enabled, detection: { status: 'running', progress: { phase: 'download', loaded: 45, total: 100 } } })
    expect(screen.getByText('Downloading subject detection… 45 %')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(props.onCancelDetection).toHaveBeenCalled()
  })

  it('shows that the subject is being found', () => {
    renderCard({ settings: enabled, detection: { status: 'running', progress: { phase: 'detecting' } } })
    expect(screen.getByText('Finding subject…')).toBeTruthy()
  })

  it('explains a memory failure without crashing', () => {
    renderCard({ detection: { status: 'error', kind: 'memory', message: 'std::bad_alloc' } })
    expect(screen.getByRole('alert').textContent).toMatch(/not enough memory/i)
  })

  it('warns when no subject was found', () => {
    renderCard({ settings: enabled, hasMask: true, subjectMissing: true })
    expect(screen.getByText(/No subject found/)).toBeTruthy()
  })

  it('removes the downloaded model', () => {
    const props = renderCard({ modelCached: true })
    fireEvent.click(screen.getByRole('button', { name: 'Remove downloaded model (98 MB)' }))
    expect(props.onRemoveModel).toHaveBeenCalled()
  })
})

describe('PortraitPrepCard settings', () => {
  it('applies a preset', () => {
    const props = renderCard({ settings: enabled, hasMask: true })
    fireEvent.change(screen.getByLabelText('Preset'), { target: { value: 'animal' } })
    expect(props.onSettingsChange).toHaveBeenCalledWith({ ...enabled, ...portraitPresets.animal })
  })

  it('changes background gray, outline and local contrast', () => {
    const props = renderCard({ settings: enabled, hasMask: true })
    fireEvent.change(screen.getByLabelText('Background gray'), { target: { value: '90' } })
    expect(props.onSettingsChange).toHaveBeenLastCalledWith({ ...enabled, backgroundGray: 90 })
    fireEvent.change(screen.getByLabelText('Outline'), { target: { value: '20' } })
    expect(props.onSettingsChange).toHaveBeenLastCalledWith({ ...enabled, outlineStrength: 20 })
    fireEvent.change(screen.getByLabelText('Local contrast'), { target: { value: '35' } })
    expect(props.onSettingsChange).toHaveBeenLastCalledWith({ ...enabled, localContrast: 35 })
  })

  it('chooses the smoothing level', () => {
    const props = renderCard({ settings: enabled, hasMask: true })
    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    expect(props.onSettingsChange).toHaveBeenCalledWith({ ...enabled, smoothing: 'light' })
  })

  it('switches marking the subject as important', () => {
    const props = renderCard({ settings: enabled, hasMask: true })
    fireEvent.click(screen.getByRole('switch', { name: 'Mark subject as important' }))
    expect(props.onSettingsChange).toHaveBeenCalledWith({ ...enabled, markSubjectImportant: false })
  })

  it('opens the subject correction with add and remove tools', () => {
    const props = renderCard({ settings: enabled, hasMask: true })
    fireEvent.click(screen.getByRole('button', { name: 'Correct subject' }))
    expect(props.onCorrectingChange).toHaveBeenCalledWith(true)
    cleanup()
    const correcting = renderCard({ settings: enabled, hasMask: true, correcting: true })
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(correcting.onCorrectionToolChange).toHaveBeenCalledWith('remove')
    fireEvent.click(screen.getByRole('button', { name: 'Done correcting' }))
    expect(correcting.onCorrectingChange).toHaveBeenCalledWith(false)
  })

  it('credits the model and the runtime', () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'About subject detection' }))
    expect(screen.getByText(/BiRefNet/)).toBeTruthy()
    expect(screen.getByText(/onnxruntime-web/)).toBeTruthy()
  })
})
