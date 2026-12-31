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
