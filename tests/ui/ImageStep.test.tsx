// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ImageStep } from '../../src/ui/ImageStep.tsx'
import { sampleImages } from '../../src/ui/samples.ts'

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

describe('ImageStep samples', () => {
  it('renders one button per sample with its title', () => {
    render(<ImageStep onImageReady={vi.fn()} onCropChange={vi.fn()} />)
    for (const sample of sampleImages) {
      expect(screen.getByRole('button', { name: sample.title })).toBeTruthy()
    }
    expect(sampleImages).toHaveLength(6)
  })

  it('fetches the sample file and reports it through the shared loader', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Blob(['jpg'], { type: 'image/jpeg' })))
    vi.stubGlobal('fetch', fetchMock)
    const onImageReady = vi.fn()
    const onCropChange = vi.fn()
    render(<ImageStep onImageReady={onImageReady} onCropChange={onCropChange} />)
    const whale = sampleImages.find((sample) => sample.id === 'whale')!
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: whale.title }))
    })
    await waitFor(() => expect(onImageReady).toHaveBeenCalledTimes(1))
    expect(fetchMock).toHaveBeenCalledWith(`${import.meta.env.BASE_URL}samples/${whale.file}`)
    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(File), { imageOrientation: 'from-image' })
    expect(onImageReady.mock.calls[0][0].fileName).toBe('Whale tail.jpg')
    expect(onImageReady.mock.calls[0][0].width).toBe(2)
    expect(onCropChange).toHaveBeenCalled()
  })

  it('starts a sample with its hand-picked crop', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Blob(['jpg'], { type: 'image/jpeg' }))))
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 960, height: 720, close: vi.fn() }))
    const onCropChange = vi.fn()
    const onImageReady = vi.fn()
    render(<ImageStep onImageReady={onImageReady} onCropChange={onCropChange} />)
    const clownfish = sampleImages.find((sample) => sample.id === 'clownfish')!
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: clownfish.title }))
    })
    await waitFor(() => expect(onCropChange).toHaveBeenCalledTimes(1))
    expect(onCropChange).toHaveBeenCalledWith(clownfish.crop)
    expect(onImageReady.mock.calls[0][0].crop).toEqual(clownfish.crop)
  })

  it('keeps the centered crop for an uploaded photo', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 960, height: 720, close: vi.fn() }))
    const onCropChange = vi.fn()
    const { container } = render(<ImageStep onImageReady={vi.fn()} onCropChange={onCropChange} />)
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['jpg'], 'own.jpg', { type: 'image/jpeg' })] } })
    })
    await waitFor(() => expect(onCropChange).toHaveBeenCalledTimes(1))
    expect(onCropChange).toHaveBeenCalledWith({ left: 120, top: 0, size: 720 })
  })

  it('shows a loading state while fetching', async () => {
    let resolveFetch: (response: Response) => void = () => {}
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>((resolve) => { resolveFetch = resolve })))
    render(<ImageStep onImageReady={vi.fn()} onCropChange={vi.fn()} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: sampleImages[0].title }))
    })
    expect(screen.getByText('Loading…')).toBeTruthy()
    await act(async () => {
      resolveFetch(new Response(new Blob(['jpg'])))
    })
    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
  })

  it('disables the file input and the samples while an image is loading', async () => {
    let resolveFetch: (response: Response) => void = () => {}
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>((resolve) => { resolveFetch = resolve })))
    render(<ImageStep onImageReady={vi.fn()} onCropChange={vi.fn()} />)
    const fileInput = screen.getByLabelText('Choose photo') as HTMLInputElement
    expect(fileInput.disabled).toBe(false)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: sampleImages[0].title }))
    })
    expect(fileInput.disabled).toBe(true)
    await act(async () => {
      resolveFetch(new Response(new Blob(['jpg'])))
    })
    await waitFor(() => expect(fileInput.disabled).toBe(false))
  })

  it('uses the small thumbnails for the buttons', () => {
    const { container } = render(<ImageStep onImageReady={vi.fn()} onCropChange={vi.fn()} />)
    const sources = Array.from(container.querySelectorAll('img')).map((image) => image.getAttribute('src'))
    expect(sources).toHaveLength(6)
    for (const source of sources) expect(source).toContain('samples/thumbs/')
  })

  it('shows an error when the fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 404 })))
    const onImageReady = vi.fn()
    render(<ImageStep onImageReady={onImageReady} onCropChange={vi.fn()} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: sampleImages[0].title }))
    })
    expect((await screen.findByRole('alert')).textContent).toMatch(/sample/i)
    expect(onImageReady).not.toHaveBeenCalled()
  })

  it('lists credits behind a toggle', () => {
    render(<ImageStep onImageReady={vi.fn()} onCropChange={vi.fn()} />)
    expect(screen.getByText('Sample photos: public domain / CC0 via Wikimedia Commons')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /commons/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Credits' }))
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(6)
    expect(links[0].getAttribute('target')).toBe('_blank')
    expect(links[0].getAttribute('rel')).toBe('noopener')
  })
})

describe('ImageStep transparent uploads', () => {
  const upload = async (pixels: number[]) => {
    fakeContext.getImageData = () => ({ data: Uint8ClampedArray.from(pixels) })
    const onImageReady = vi.fn()
    const { container } = render(<ImageStep onImageReady={onImageReady} onCropChange={vi.fn()} />)
    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(['png'], 'cutout.png', { type: 'image/png' })] } })
    })
    await waitFor(() => expect(onImageReady).toHaveBeenCalledTimes(1))
    return onImageReady.mock.calls[0][0]
  }

  afterEach(() => {
    fakeContext.getImageData = () => ({ data: new Uint8ClampedArray(2 * 2 * 4).fill(200) })
  })

  it('keeps the transparency of a PNG as the subject mask before flattening on white', async () => {
    const payload = await upload([10, 20, 30, 0, 10, 20, 30, 255, 10, 20, 30, 255, 10, 20, 30, 255])
    expect(Array.from(payload.subjectMask.values)).toEqual([0, 255, 255, 255])
    expect(Array.from(payload.rgba.slice(0, 4))).toEqual([255, 255, 255, 255])
  })

  it('reports no subject mask for an opaque photo', async () => {
    const payload = await upload(Array.from({ length: 16 }, (_, index) => (index % 4 === 3 ? 255 : 90)))
    expect(payload.subjectMask).toBeUndefined()
  })
})
