import { useRef, useState } from 'react'
import type { ChangeEvent, MouseEvent } from 'react'

interface PipetteProps {
  onPick: (hex: string) => void
}

const neighborhoodRadius = 2
const maxCanvasSide = 640

const toHex = (value: number) => Math.round(value).toString(16).padStart(2, '0')

export function Pipette({ onPick }: PipetteProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hasImage, setHasImage] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    const canvas = canvasRef.current
    if (!file || !canvas) return
    setErrorMessage(null)
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      const scale = Math.min(1, maxCanvasSide / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.getContext('2d', { willReadFrequently: true })?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      setHasImage(true)
    } catch {
      setErrorMessage('The photo could not be loaded.')
    }
  }

  const handleClick = (event: MouseEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return
    const bounds = canvas.getBoundingClientRect()
    const centerX = Math.floor(((event.clientX - bounds.left) / bounds.width) * canvas.width)
    const centerY = Math.floor(((event.clientY - bounds.top) / bounds.height) * canvas.height)
    const fromX = Math.max(0, centerX - neighborhoodRadius)
    const fromY = Math.max(0, centerY - neighborhoodRadius)
    const toX = Math.min(canvas.width - 1, centerX + neighborhoodRadius)
    const toY = Math.min(canvas.height - 1, centerY + neighborhoodRadius)
    const pixels = context.getImageData(fromX, fromY, toX - fromX + 1, toY - fromY + 1).data
    const pixelCount = pixels.length / 4
    const sums = [0, 0, 0]
    for (let index = 0; index < pixelCount; index++) {
      for (let channel = 0; channel < 3; channel++) sums[channel] += pixels[index * 4 + channel]
    }
    onPick(`#${sums.map((sum) => toHex(sum / pixelCount)).join('')}`.toUpperCase())
  }

  return (
    <div className="pipette">
      <label>
        <span>Pipette: load photo</span>
        <input type="file" accept="image/*" onChange={handleFileChange} />
      </label>
      {errorMessage && (
        <p role="alert" className="banner banner-danger">
          {errorMessage}
        </p>
      )}
      <canvas
        ref={canvasRef}
        hidden={!hasImage}
        onClick={handleClick}
      />
      {hasImage && <p className="hint-text">Click picks the average of 5×5 pixels.</p>}
    </div>
  )
}
