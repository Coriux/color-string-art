import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent } from 'react'
import { fitWithin, flattenOnWhite } from '../domain/imageInput.ts'
import type { CropSquare } from '../domain/imageInput.ts'

export interface ImageReadyPayload {
  sourceImageDataUrl: string
  width: number
  height: number
  rgba: Uint8ClampedArray
  fileName: string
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
  const displayCanvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<{ pointerX: number; pointerY: number; crop: CropSquare } | null>(null)
  const cropRef = useRef<CropSquare | null>(null)
  cropRef.current = crop

  const updateCrop = useCallback(
    (next: CropSquare) => {
      if (!image) return
      const clamped = clampCrop(next, image.width, image.height)
      setCrop(clamped)
      onCropChange(clamped)
    },
    [image, onCropChange],
  )

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      const fitted = fitWithin(bitmap.width, bitmap.height, maxImageSide)
      const canvas = document.createElement('canvas')
      canvas.width = fitted.width
      canvas.height = fitted.height
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('Canvas nicht verfügbar')
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, fitted.width, fitted.height)
      bitmap.close()
      const rgba = flattenOnWhite(context.getImageData(0, 0, fitted.width, fitted.height).data)
      context.putImageData(new ImageData(rgba, fitted.width, fitted.height), 0, 0)
      const initialCrop = centeredCrop(fitted.width, fitted.height)
      setImage({ width: fitted.width, height: fitted.height, rgba, canvas })
      setCrop(initialCrop)
      onImageReady({
        sourceImageDataUrl: canvas.toDataURL('image/jpeg', 0.85),
        width: fitted.width,
        height: fitted.height,
        rgba,
        fileName: file.name,
      })
      onCropChange(initialCrop)
    } catch {
      setErrorMessage('Das Bild konnte nicht geladen werden. Bitte eine andere Datei wählen.')
    } finally {
      setIsLoading(false)
    }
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

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span>Foto auswählen</span>
        <input type="file" accept="image/*" onChange={handleFileChange} />
      </label>
      {isLoading && <p>Bild wird geladen ...</p>}
      {errorMessage && <p role="alert">{errorMessage}</p>}
      {image && crop && (
        <>
          <canvas
            ref={displayCanvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            style={{ maxWidth: '100%', maxHeight: '70vh', touchAction: 'none', cursor: 'grab', alignSelf: 'center' }}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>Zoom</span>
            <input
              type="range"
              min={minimumCropShare}
              max={1}
              step={0.01}
              value={zoomShare}
              onChange={handleZoomChange}
              style={{ flex: 1 }}
            />
          </label>
          <p style={{ margin: 0, fontSize: 14 }}>
            Kreis ziehen, Mausrad oder Regler zoomt.
          </p>
        </>
      )}
    </section>
  )
}
