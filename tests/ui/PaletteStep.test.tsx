// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { defaultThreadLibrary } from '../../src/domain/threadLibrary.ts'
import { suggestPalette } from '../../src/engine/palette.ts'
import { PaletteStep } from '../../src/ui/PaletteStep.tsx'

const storageMock = vi.hoisted(() => ({ loadLibrary: vi.fn(), saveLibrary: vi.fn() }))

vi.mock('../../src/platform/storage.ts', () => ({ storage: storageMock }))
vi.mock('../../src/engine/palette.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/engine/palette.ts')>()
  return { ...original, suggestPalette: vi.fn(original.suggestPalette) }
})

const resolution = 8
const switchName = 'Vivid colors'

const renderStep = (vividColors: boolean, onVividColorsChange = vi.fn()) => {
  render(
    <PaletteStep
      target={new Float32Array(resolution * resolution * 3).fill(0.3)}
      weights={new Float32Array(resolution * resolution).fill(1)}
      resolution={resolution}
      background="#FFFFFF"
      threads={[]}
      vividColors={vividColors}
      saturation={100}
      engine="layered"
      onEngineChange={vi.fn()}
      onBackgroundChange={vi.fn()}
      onThreadsChange={vi.fn()}
      onVividColorsChange={onVividColorsChange}
    />,
  )
  return onVividColorsChange
}

beforeEach(() => {
  storageMock.loadLibrary.mockResolvedValue(defaultThreadLibrary)
})

afterEach(() => {
  cleanup()
  vi.mocked(suggestPalette).mockClear()
})

describe('PaletteStep vivid colors', () => {
  it('shows the switch with the stored state', () => {
    renderStep(true)
    expect((screen.getByRole('switch', { name: switchName }) as HTMLInputElement).checked).toBe(true)
  })

  it('says what the switch changes, including the saturation in the Adjust step', () => {
    renderStep(false)
    expect(screen.getByText(/one dark thread.*weighs color more strongly.*Saturation in the Adjust step to \+100.*back to 0/)).toBeTruthy()
  })

  it('reports switch changes', () => {
    const onChange = renderStep(false)
    fireEvent.click(screen.getByRole('switch', { name: switchName }))
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it.each([true, false])('passes vivid = %s and the saturation to the suggestion', async (vividColors) => {
    renderStep(vividColors)
    const suggestButton = screen.getByRole('button', { name: 'Suggest' }) as HTMLButtonElement
    await waitFor(() => expect(suggestButton.disabled).toBe(false))
    fireEvent.click(suggestButton)
    expect(vi.mocked(suggestPalette).mock.calls[0][8]).toEqual({ vivid: vividColors, saturation: 100 })
  })
})

const renderWithEngine = (engine: 'layered' | 'classic', onEngineChange = vi.fn()) => {
  render(
    <PaletteStep
      target={new Float32Array(resolution * resolution * 3).fill(0.3)}
      weights={new Float32Array(resolution * resolution).fill(1)}
      resolution={resolution}
      background="#FFFFFF"
      threads={engine === 'classic' ? [{ id: 'schwarz', name: 'Black', hex: '#151515' }] : []}
      vividColors={false}
      saturation={0}
      engine={engine}
      onEngineChange={onEngineChange}
      onBackgroundChange={vi.fn()}
      onThreadsChange={vi.fn()}
      onVividColorsChange={vi.fn()}
    />,
  )
  return onEngineChange
}

describe('PaletteStep mode choice', () => {
  it('offers color and classic black & white with the current mode pressed', () => {
    renderWithEngine('layered')
    expect(screen.getByRole('button', { name: 'Color (layered)' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Classic black & white' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByText('Classic uses one black thread on a white board; each line goes where the picture is darkest.')).toBeTruthy()
  })

  it('reports the chosen mode', () => {
    const onEngineChange = renderWithEngine('layered')
    fireEvent.click(screen.getByRole('button', { name: 'Classic black & white' }))
    expect(onEngineChange).toHaveBeenCalledWith('classic')
  })

  it('shows thread and background as fixed in classic mode and hides the color tools', () => {
    renderWithEngine('classic')
    expect(screen.getByRole('button', { name: 'Classic black & white' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Thread: Black (fixed)')).toBeTruthy()
    expect(screen.getByText('Background: White (fixed)')).toBeTruthy()
    expect(screen.queryByLabelText('Background Hex')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Suggest' })).toBeNull()
    expect(screen.queryByRole('switch', { name: switchName })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Library' })).toBeNull()
  })

  it('switches back to color', () => {
    const onEngineChange = renderWithEngine('classic')
    fireEvent.click(screen.getByRole('button', { name: 'Color (layered)' }))
    expect(onEngineChange).toHaveBeenCalledWith('layered')
  })
})
