import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent } from 'react'
import { applyBrush, circleWeights, effectiveWeights, hasImportantWeight, importantWeight, normalWeight, unimportantWeight } from '../domain/imageInput.ts'
import { targetToRgba } from './targetImage.ts'

interface MaskBrushProps {
  target: Float32Array
  resolution: number
  initialWeights?: Float32Array
  focusMode: boolean
  onWeightsChange: (weights: Float32Array) => void
  onFocusModeChange: (focusMode: boolean) => void
}

interface BrushTool {
  label: string
  value: number
}

const tools: BrushTool[] = [
  { label: 'Important', value: importantWeight },
  { label: 'Unimportant', value: unimportantWeight },
  { label: 'Eraser', value: normalWeight },
]

const focusModeLabel = 'Focus mode – everything not marked Important counts as unimportant'
const focusModeHint = 'Mark your subject with Important first'

function blend(base: number, overlay: number, share: number): number {
  return Math.round(base * (1 - share) + overlay * share)
}

function renderWithOverlay(base: Uint8ClampedArray, weights: Float32Array): ImageData {
  const pixels = new Uint8ClampedArray(base.length)
  for (let index = 0; index < weights.length; index++) {
    const offset = index * 4
    const weight = weights[index]
    let red = base[offset]
    let green = base[offset + 1]
    let blue = base[offset + 2]
    if (weight === 0) {
      red = blend(red, 0, 0.7)
      green = blend(green, 0, 0.7)
      blue = blend(blue, 0, 0.7)
    } else if (weight > 1) {
      red = blend(red, 0, 0.45)
      green = blend(green, 255, 0.45)
      blue = blend(blue, 0, 0.45)
    } else if (weight < 1) {
      red = blend(red, 255, 0.45)
      green = blend(green, 0, 0.45)
      blue = blend(blue, 0, 0.45)
    }
    pixels[offset] = red
    pixels[offset + 1] = green
    pixels[offset + 2] = blue
    pixels[offset + 3] = 255
  }
  return new ImageData(pixels, Math.sqrt(weights.length), Math.sqrt(weights.length))
}

export function MaskBrush({ target, resolution, initialWeights, focusMode, onWeightsChange, onFocusModeChange }: MaskBrushProps) {
  const [toolValue, setToolValue] = useState(importantWeight)
  const [hasImportant, setHasImportant] = useState(() => (initialWeights ? hasImportantWeight(initialWeights) : false))
  const [brushRadius, setBrushRadius] = useState(Math.max(2, Math.round(resolution / 20)))
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const weightsRef = useRef<Float32Array | null>(null)
  const baseRef = useRef<Uint8ClampedArray | null>(null)
  const lastPointRef = useRef<{ x: number; y: number } | null>(null)
  const focusModeRef = useRef(focusMode)

  const redraw = useCallback(() => {
    const context = canvasRef.current?.getContext('2d')
    if (!context) return
    if (!baseRef.current || !weightsRef.current) return
    context.putImageData(renderWithOverlay(baseRef.current, effectiveWeights(weightsRef.current, focusModeRef.current)), 0, 0)
  }, [])

  useEffect(() => {
    baseRef.current = targetToRgba(target, resolution)
    weightsRef.current = initialWeights ? initialWeights.slice() : circleWeights(resolution)
    setHasImportant(hasImportantWeight(weightsRef.current))
    redraw()
  }, [target, resolution, initialWeights, redraw])

  useEffect(() => {
    focusModeRef.current = focusMode
    redraw()
  }, [focusMode, redraw])

  const toImagePoint = (event: PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * resolution - 0.5,
      y: ((event.clientY - bounds.top) / bounds.height) * resolution - 0.5,
    }
  }

  const paintTo = (point: { x: number; y: number }) => {
    const weights = weightsRef.current
    if (!weights) return
    const previous = lastPointRef.current ?? point
    const distance = Math.hypot(point.x - previous.x, point.y - previous.y)
    const steps = Math.max(1, Math.ceil(distance / Math.max(1, brushRadius / 2)))
    for (let step = 1; step <= steps; step++) {
      const share = step / steps
      applyBrush(
        weights,
        resolution,
        previous.x + (point.x - previous.x) * share,
        previous.y + (point.y - previous.y) * share,
        brushRadius,
        toolValue,
      )
    }
    lastPointRef.current = point
    redraw()
  }

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    lastPointRef.current = null
    paintTo(toImagePoint(event))
  }

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!lastPointRef.current) return
    paintTo(toImagePoint(event))
  }

  const handlePointerEnd = () => {
    if (!lastPointRef.current) return
    lastPointRef.current = null
    if (!weightsRef.current) return
    setHasImportant(hasImportantWeight(weightsRef.current))
    onWeightsChange(weightsRef.current.slice())
  }

  const handleReset = () => {
    weightsRef.current = circleWeights(resolution)
    setHasImportant(false)
    redraw()
    onWeightsChange(weightsRef.current.slice())
  }

  const handleRadiusChange = (event: ChangeEvent<HTMLInputElement>) => {
    setBrushRadius(Number(event.target.value))
  }

  return (
    <section className="split-layout">
      <div className="split-side card">
        <label className="switch">
          <input type="checkbox" role="switch" checked={focusMode} onChange={(event) => onFocusModeChange(event.target.checked)} />
          <span>{focusModeLabel}</span>
        </label>
        {focusMode && !hasImportant && (
          <p role="status" className="banner banner-warning">
            {focusModeHint}
          </p>
        )}
        <div className="segmented">
          {tools.map((tool) => (
            <button
              key={tool.label}
              type="button"
              aria-pressed={toolValue === tool.value}
              onClick={() => setToolValue(tool.value)}
            >
              {tool.label}
            </button>
          ))}
        </div>
        <label>
          <span>Brush size</span>
          <input
            type="range"
            min={1}
            max={Math.max(2, Math.round(resolution / 4))}
            step={1}
            value={brushRadius}
            onChange={handleRadiusChange}
          />
        </label>
        <p className="hint-text">
          {focusMode
            ? 'Green: important (4x). Red: unimportant (0.25x) – in focus mode this includes everything unmarked.'
            : 'Green: important (4x). Red: unimportant (0.25x). Eraser resets to normal.'}
        </p>
        <button type="button" className="button-ghost" onClick={handleReset}>
          Reset all
        </button>
      </div>
      <div className="split-main">
        <div className="canvas-frame">
          <canvas
            ref={canvasRef}
            className="work-canvas brush-canvas"
            width={resolution}
            height={resolution}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
          />
        </div>
      </div>
    </section>
  )
}
