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
const switchName = 'Colorful suggestion (favor distinct hues)'

const renderStep = (colorfulPalette: boolean, onColorfulPaletteChange = vi.fn()) => {
  render(
    <PaletteStep
      target={new Float32Array(resolution * resolution * 3).fill(0.3)}
      weights={new Float32Array(resolution * resolution).fill(1)}
      resolution={resolution}
      background="#FFFFFF"
      threads={[]}
      colorfulPalette={colorfulPalette}
      engine="layered"
      onEngineChange={vi.fn()}
      onBackgroundChange={vi.fn()}
      onThreadsChange={vi.fn()}
      onColorfulPaletteChange={onColorfulPaletteChange}
    />,
  )
  return onColorfulPaletteChange
}

beforeEach(() => {
  storageMock.loadLibrary.mockResolvedValue(defaultThreadLibrary)
})

afterEach(() => {
  cleanup()
  vi.mocked(suggestPalette).mockClear()
})

describe('PaletteStep colorful suggestion', () => {
  it('shows the switch with the stored state', () => {
    renderStep(true)
    expect((screen.getByRole('switch', { name: switchName }) as HTMLInputElement).checked).toBe(true)
  })

  it('reports switch changes', () => {
    const onChange = renderStep(false)
    fireEvent.click(screen.getByRole('switch', { name: switchName }))
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it.each([true, false])('passes colorful = %s to the suggestion', async (colorfulPalette) => {
    renderStep(colorfulPalette)
    const suggestButton = screen.getByRole('button', { name: 'Suggest' }) as HTMLButtonElement
    await waitFor(() => expect(suggestButton.disabled).toBe(false))
    fireEvent.click(suggestButton)
    expect(vi.mocked(suggestPalette).mock.calls[0][8]).toEqual({ colorful: colorfulPalette })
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
      colorfulPalette={false}
      engine={engine}
      onEngineChange={onEngineChange}
      onBackgroundChange={vi.fn()}
      onThreadsChange={vi.fn()}
      onColorfulPaletteChange={vi.fn()}
    />,
  )
  return onEngineChange
}

describe('PaletteStep mode choice', () => {
  it('offers color and classic black & white with the current mode pressed', () => {
    renderWithEngine('layered')
    expect(screen.getByRole('button', { name: 'Color (layered)' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Classic black & white' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByText('Your 2019 algorithm: one black thread on a white board.')).toBeTruthy()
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
