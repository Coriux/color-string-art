import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent } from 'react'
import { fitWithin, flattenOnWhite } from '../domain/imageInput.ts'
import type { CropSquare } from '../domain/imageInput.ts'
import { alphaMaskOf } from '../domain/subjectMask.ts'
import type { GrayImage } from '../domain/subjectMask.ts'
import { SamplePreviewDialog } from './SamplePreviewDialog.tsx'
import { sampleImages } from './samples.ts'
import type { SampleImage } from './samples.ts'

export interface ImageReadyPayload {
  sourceImageDataUrl: string
  width: number
  height: number
  rgba: Uint8ClampedArray
  fileName: string
  crop: CropSquare
  subjectMask?: GrayImage
}

interface ImageStepProps {
  onImageReady: (payload: ImageReadyPayload) => void
  onCropChange: (crop: CropSquare) => void
}

interface LoadedImage {
  width: number
  height: number
  rgba: Uint8ClampedArray
  canvas: HTMLCanvasElement
}

const maxImageSide = 2048
const minimumCropShare = 0.1
const thumbnailSize = 72
const loadErrorText = 'The image could not be loaded. Please choose a different file.'
const sampleErrorText = 'The sample image could not be loaded. Please try again or choose your own photo.'
const sampleUrl = (sample: SampleImage): string => `${import.meta.env.BASE_URL}samples/${sample.file}`
const sampleThumbnailUrl = (sample: SampleImage): string => `${import.meta.env.BASE_URL}samples/thumbs/${sample.file}`

function centeredCrop(width: number, height: number): CropSquare {
  const size = Math.min(width, height)
  return { left: (width - size) / 2, top: (height - size) / 2, size }
}

function clampCrop(crop: CropSquare, width: number, height: number): CropSquare {
  const largest = Math.min(width, height)
  const size = Math.min(largest, Math.max(largest * minimumCropShare, crop.size))
  return {
    size,
    left: Math.min(width - size, Math.max(0, crop.left)),
    top: Math.min(height - size, Math.max(0, crop.top)),
  }
}

export function ImageStep({ onImageReady, onCropChange }: ImageStepProps) {
  const [image, setImage] = useState<LoadedImage | null>(null)
  const [crop, setCrop] = useState<CropSquare | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [showCredits, setShowCredits] = useState(false)
  const [previewSample, setPreviewSample] = useState<SampleImage | null>(null)
  const previewOpenerRef = useRef<HTMLElement | null>(null)
  const displayCanvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<{ pointerX: number; pointerY: number; crop: CropSquare } | null>(null)
  const cropRef = useRef<CropSquare | null>(null)

  useEffect(() => {
    cropRef.current = crop
  }, [crop])

  const updateCrop = useCallback(
    (next: CropSquare) => {
      if (!image) return
      const clamped = clampCrop(next, image.width, image.height)
      setCrop(clamped)
      onCropChange(clamped)
    },
    [image, onCropChange],
  )

  const loadImageFile = async (file: File, sampleCrop?: CropSquare) => {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const fitted = fitWithin(bitmap.width, bitmap.height, maxImageSide)
    const scale = fitted.width / bitmap.width
    const canvas = document.createElement('canvas')
    canvas.width = fitted.width
    canvas.height = fitted.height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('Canvas unavailable')
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, fitted.width, fitted.height)
    bitmap.close()
    const decoded = context.getImageData(0, 0, fitted.width, fitted.height).data
    const subjectMask = alphaMaskOf(decoded, fitted.width, fitted.height)
    const rgba = flattenOnWhite(decoded)
    context.putImageData(new ImageData(rgba, fitted.width, fitted.height), 0, 0)
    const initialCrop = sampleCrop
      ? clampCrop(
          { left: sampleCrop.left * scale, top: sampleCrop.top * scale, size: sampleCrop.size * scale },
          fitted.width,
          fitted.height,
        )
      : centeredCrop(fitted.width, fitted.height)
    setImage({ width: fitted.width, height: fitted.height, rgba, canvas })
    setCrop(initialCrop)
    onImageReady({
      sourceImageDataUrl: canvas.toDataURL('image/jpeg', 0.85),
      width: fitted.width,
      height: fitted.height,
      rgba,
      fileName: file.name,
      crop: initialCrop,
      ...(subjectMask ? { subjectMask } : {}),
    })
    onCropChange(initialCrop)
  }

  const runLoad = async (load: () => Promise<void>, failureText: string) => {
    setIsLoading(true)
    setErrorMessage(null)
    try {
      await load()
    } catch {
      setErrorMessage(failureText)
    } finally {
      setIsLoading(false)
    }
  }

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    await runLoad(() => loadImageFile(file), loadErrorText)
  }

  const handleSampleClick = (sample: SampleImage) =>
    runLoad(async () => {
      const response = await fetch(sampleUrl(sample))
      if (!response.ok) throw new Error(`Sample request failed (${response.status})`)
      const blob = await response.blob()
      await loadImageFile(new File([blob], `${sample.title}.jpg`, { type: blob.type || 'image/jpeg' }), sample.crop)
    }, sampleErrorText)

  const openPreview = (sample: SampleImage, opener: HTMLElement) => {
    previewOpenerRef.current = opener
    setPreviewSample(sample)
  }

  const closePreview = () => {
    setPreviewSample(null)
    previewOpenerRef.current?.focus()
  }

  const usePreviewedSample = () => {
    if (!previewSample) return
    const sample = previewSample
    setPreviewSample(null)
    previewOpenerRef.current?.focus()
    void handleSampleClick(sample)
  }

  useEffect(() => {
    const display = displayCanvasRef.current
    if (!display || !image) return
    display.width = image.width
    display.height = image.height
  }, [image])

  useEffect(() => {
    const display = displayCanvasRef.current
    if (!display || !image || !crop) return
    const context = display.getContext('2d')
    if (!context) return
    context.drawImage(image.canvas, 0, 0)
    context.save()
    context.fillStyle = 'rgba(0, 0, 0, 0.55)'
    context.beginPath()
    context.rect(0, 0, image.width, image.height)
    context.arc(crop.left + crop.size / 2, crop.top + crop.size / 2, crop.size / 2, 0, Math.PI * 2, true)
    context.fill('evenodd')
    context.restore()
    context.strokeStyle = '#ffffff'
    context.lineWidth = Math.max(2, image.width / 400)
    context.beginPath()
    context.arc(crop.left + crop.size / 2, crop.top + crop.size / 2, crop.size / 2, 0, Math.PI * 2)
    context.stroke()
  }, [image, crop])

  useEffect(() => {
    const display = displayCanvasRef.current
    if (!display || !image) return
    const handleWheel = (event: WheelEvent) => {
      const current = cropRef.current
      if (!current) return
      event.preventDefault()
      const nextSize = current.size * Math.exp(event.deltaY * 0.001)
      const centerX = current.left + current.size / 2
      const centerY = current.top + current.size / 2
      updateCrop({ left: centerX - nextSize / 2, top: centerY - nextSize / 2, size: nextSize })
    }
    display.addEventListener('wheel', handleWheel, { passive: false })
    return () => display.removeEventListener('wheel', handleWheel)
  }, [image, updateCrop])

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!crop) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { pointerX: event.clientX, pointerY: event.clientY, crop }
  }

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    if (!drag || !image) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const scale = image.width / bounds.width
    updateCrop({
      size: drag.crop.size,
      left: drag.crop.left + (event.clientX - drag.pointerX) * scale,
      top: drag.crop.top + (event.clientY - drag.pointerY) * scale,
    })
  }

  const handlePointerEnd = () => {
    dragRef.current = null
  }

  const handleZoomChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (!crop || !image) return
    const largest = Math.min(image.width, image.height)
    const nextSize = largest * Number(event.target.value)
    const centerX = crop.left + crop.size / 2
    const centerY = crop.top + crop.size / 2
    updateCrop({ left: centerX - nextSize / 2, top: centerY - nextSize / 2, size: nextSize })
  }

  const zoomShare = image && crop ? crop.size / Math.min(image.width, image.height) : 1

  const hasCrop = image !== null && crop !== null

  return (
    <section className={hasCrop ? 'split-layout' : 'step-panel'}>
      <div className="split-side card">
        <label>
          <span>Choose photo</span>
          <input type="file" accept="image/*" disabled={isLoading} onChange={handleFileChange} />
        </label>
        <div className="stack">
          <span className="hint-text">Or try a sample:</span>
          <div className="sample-grid">
            {sampleImages.map((sample) => (
              <div key={sample.id} className="sample-item">
                <button
                  type="button"
                  className="sample-thumbnail-button"
                  title={sample.title}
                  aria-label={sample.title}
                  disabled={isLoading}
                  onClick={() => handleSampleClick(sample)}
                >
                  <img
                    className="sample-thumbnail"
                    src={sampleThumbnailUrl(sample)}
                    alt=""
                    width={thumbnailSize}
                    height={thumbnailSize}
                  />
                </button>
                <button
                  type="button"
                  className="button-ghost sample-example-button"
                  aria-label={`Example result: ${sample.title}`}
                  onClick={(event) => openPreview(sample, event.currentTarget)}
                >
                  Example result
                </button>
              </div>
            ))}
          </div>
          <p className="hint-text">
            Sample photos: public domain / CC0 via Wikimedia Commons{' '}
            <button
              type="button"
              className="button-ghost button-small"
              aria-expanded={showCredits}
              onClick={() => setShowCredits((shown) => !shown)}
            >
              Credits
            </button>
          </p>
          {showCredits && (
            <ul className="credits-list">
              {sampleImages.map((sample) => (
                <li key={sample.id}>
                  {sample.title} – {sample.author} – {sample.license} –{' '}
                  <a href={sample.sourceUrl} target="_blank" rel="noopener">
                    Wikimedia Commons
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
        {previewSample && (
          <SamplePreviewDialog
            sample={previewSample}
            thumbnailUrl={sampleThumbnailUrl(previewSample)}
            onClose={closePreview}
            onUsePhoto={usePreviewedSample}
          />
        )}
        {isLoading && <p className="banner">Loading…</p>}
        {errorMessage && (
          <p role="alert" className="banner banner-danger">
            {errorMessage}
          </p>
        )}
        {hasCrop && (
          <>
            <label className="label-inline">
              <span>Zoom</span>
              <input
                type="range"
                min={minimumCropShare}
                max={1}
                step={0.01}
                value={zoomShare}
                onChange={handleZoomChange}
              />
            </label>
            <p className="hint-text">Drag the circle; mouse wheel or slider zooms.</p>
          </>
        )}
      </div>
      {hasCrop && (
        <div className="split-main">
          <div className="canvas-frame">
            <canvas
              ref={displayCanvasRef}
              className="work-canvas crop-canvas"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
            />
          </div>
        </div>
      )}
    </section>
  )
}
