// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ImageStep } from '../../src/ui/ImageStep.tsx'
import { sampleImages } from '../../src/ui/samples.ts'

const stats = {
  palette: [
    { id: 'gelb', name: 'Yellow', hex: '#FFD500' },
    { id: 'schwarz', name: 'Black', hex: '#111111' },
  ],
  linesPerLayer: [900, 1100],
  metersPerLayer: [1200.4, 1799.6],
  meanCoverage: 0.456,
  stoppedBecause: 'budget',
  runtimeSeconds: 61.2,
  settings: { colors: 4, budgetMeters: 5000, metric: 'linearRgb', pins: 288 },
}

const fakeContext = {
  imageSmoothingQuality: 'high',
  drawImage: vi.fn(),
  getImageData: () => ({ data: new Uint8ClampedArray(2 * 2 * 4).fill(200) }),
  putImageData: vi.fn(),
  save: vi.fn(),
  restore: vi.fn(),
  beginPath: vi.fn(),
  rect: vi.fn(),
  arc: vi.fn(),
  fill: vi.fn(),
  stroke: vi.fn(),
}

const whale = sampleImages.find((sample) => sample.id === 'whale')!
const statsUrl = `${import.meta.env.BASE_URL}samples/previews/${whale.id}.json`

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeContext as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AAAA')
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray
      width: number
      height: number
      constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data
        this.width = width
        this.height = height
      }
    },
  )
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 2, height: 2, close: vi.fn() }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const exampleButton = () => screen.getByRole('button', { name: `Example result: ${whale.title}` })

describe('sample example result dialog', () => {
  it('does not fetch anything until opened, then shows meters and coverage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(stats)))
    vi.stubGlobal('fetch', fetchMock)
    render(<ImageStep onImageReady={vi.fn()} onCropChange={vi.fn()} />)
    expect(fetchMock).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(exampleButton())
    })
    expect(fetchMock).toHaveBeenCalledWith(statsUrl)
    const dialog = await screen.findByRole('dialog')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    await screen.findByText('Yellow')
    expect(screen.getByText('Black')).toBeTruthy()
    expect(screen.getByText(/1,?200\.4 m/)).toBeTruthy()
    expect(screen.getByText(/3,?000\.0 m/)).toBeTruthy()
    expect(screen.getByText(/45\.6\s?%/)).toBeTruthy()
    expect(
      screen.getByText('Precomputed with default settings: auto palette (4 colors), thread length up to 5,000 m, 288 pins.'),
    ).toBeTruthy()
    const sources = Array.from(dialog.querySelectorAll('img')).map((image) => image.getAttribute('src'))
    expect(sources).toContain(`${import.meta.env.BASE_URL}samples/previews/${whale.id}.png`)
  })

  it('shows a loading state, then closes with Escape and returns focus', async () => {
    let resolveFetch: (response: Response) => void = () => {}
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>((resolve) => { resolveFetch = resolve })))
    render(<ImageStep onImageReady={vi.fn()} onCropChange={vi.fn()} />)
    const opener = exampleButton()
    opener.focus()
    await act(async () => {
      fireEvent.click(opener)
    })
    expect(screen.getByText('Loading example…')).toBeTruthy()
    await act(async () => {
      resolveFetch(new Response(JSON.stringify(stats)))
    })
    await screen.findByText('Yellow')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(opener)
  })

  it('shows an error for malformed stats', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ palette: 'nope' }))))
    render(<ImageStep onImageReady={vi.fn()} onCropChange={vi.fn()} />)
    await act(async () => {
      fireEvent.click(exampleButton())
    })
    expect((await screen.findByRole('alert')).textContent).toMatch(/example result could not be loaded/i)
  })

  it('shows an error when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 404 })))
    render(<ImageStep onImageReady={vi.fn()} onCropChange={vi.fn()} />)
    await act(async () => {
      fireEvent.click(exampleButton())
    })
    expect((await screen.findByRole('alert')).textContent).toMatch(/example result could not be loaded/i)
  })

  it('loads the sample through the normal path with "Use this photo"', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) =>
      url.endsWith('.json')
        ? new Response(JSON.stringify(stats))
        : new Response(new Blob(['jpg'], { type: 'image/jpeg' })),
    )
    vi.stubGlobal('fetch', fetchMock)
    const onImageReady = vi.fn()
    render(<ImageStep onImageReady={onImageReady} onCropChange={vi.fn()} />)
    await act(async () => {
      fireEvent.click(exampleButton())
    })
    await screen.findByText('Yellow')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Use this photo' }))
    })
    await waitFor(() => expect(onImageReady).toHaveBeenCalledTimes(1))
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}samples/${whale.file}`)
    expect(onImageReady.mock.calls[0][0].fileName).toBe('Whale tail.jpg')
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
