import { useCallback, useEffect, useRef } from 'react'
import type { CropSquare } from '../domain/imageInput.ts'
import { paintSubjectMask, subjectCoverage, withCorrections } from '../domain/subjectMask.ts'
import type { GrayImage } from '../domain/subjectMask.ts'
import { useBrushStroke } from './brushStroke.ts'
import type { CorrectionTool } from './PortraitPrepCard.tsx'
import { targetToRgba } from './targetImage.ts'

interface SubjectBrushProps {
  target: Float32Array
  resolution: number
  mask: GrayImage
  sourceWidth: number
  sourceHeight: number
  crop: CropSquare
  tool: CorrectionTool
  radius: number
  onMaskChange: (mask: GrayImage, stroke: GrayImage) => void
}

const backgroundDimShare = 0.6
const backgroundTint = [180, 30, 30]

const cloneMask = (mask: GrayImage): GrayImage => ({ ...mask, values: mask.values.slice() })

function renderSubjectOverlay(base: Uint8ClampedArray, coverage: Float32Array, resolution: number): ImageData {
  const pixels = new Uint8ClampedArray(base.length)
  for (let index = 0; index < coverage.length; index++) {
    const backgroundShare = (1 - coverage[index]) * backgroundDimShare
    for (let channel = 0; channel < 3; channel++) {
      pixels[index * 4 + channel] = Math.round(base[index * 4 + channel] * (1 - backgroundShare) + backgroundTint[channel] * backgroundShare * 0.5)
    }
    pixels[index * 4 + 3] = 255
  }
  return new ImageData(pixels, resolution, resolution)
}

export function SubjectBrush({ target, resolution, mask, sourceWidth, sourceHeight, crop, tool, radius, onMaskChange }: SubjectBrushProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const workingMaskRef = useRef<GrayImage>(cloneMask(mask))
  const strokeRef = useRef<GrayImage | null>(null)
  const baseRef = useRef<Uint8ClampedArray | null>(null)

  const redraw = useCallback(() => {
    const context = canvasRef.current?.getContext('2d')
    if (!context || !baseRef.current) return
    const coverage = subjectCoverage(workingMaskRef.current, sourceWidth, sourceHeight, crop, resolution)
    context.putImageData(renderSubjectOverlay(baseRef.current, coverage, resolution), 0, 0)
  }, [sourceWidth, sourceHeight, crop, resolution])

  useEffect(() => {
    workingMaskRef.current = cloneMask(withCorrections(mask, workingMaskRef.current, strokeRef.current))
    baseRef.current = targetToRgba(target, resolution)
    redraw()
  }, [mask, target, resolution, redraw])

  const strokeHandlers = useBrushStroke({
    resolution,
    radius,
    paintAt(x, y) {
      const workingMask = workingMaskRef.current
      strokeRef.current ??= { ...workingMask, values: new Uint8ClampedArray(workingMask.values.length) }
      paintSubjectMask(workingMask, sourceWidth, sourceHeight, crop, resolution, x, y, radius, tool === 'add' ? 255 : 0)
      paintSubjectMask(strokeRef.current, sourceWidth, sourceHeight, crop, resolution, x, y, radius, 255)
    },
    onStrokeChange: redraw,
    onStrokeEnd() {
      const stroke = strokeRef.current
      strokeRef.current = null
      if (stroke) onMaskChange(cloneMask(workingMaskRef.current), stroke)
    },
  })

  return (
    <canvas
      ref={canvasRef}
      className="work-canvas adjust-canvas brush-canvas"
      width={resolution}
      height={resolution}
      aria-label="Correct subject"
      {...strokeHandlers}
    />
  )
}
