import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent } from 'react'
import { applyBrush, circleWeights } from '../domain/imageInput.ts'
import { linearToSrgb } from '../engine/color.ts'

interface MaskBrushProps {
  target: Float32Array
  resolution: number
  initialWeights?: Float32Array
  onWeightsChange: (weights: Float32Array) => void
}

interface BrushTool {
  label: string
  value: number
}

const tools: BrushTool[] = [
  { label: 'Wichtig', value: 4 },
  { label: 'Unwichtig', value: 0.25 },
  { label: 'Radierer', value: 1 },
]

function toSrgbByte(linear: number): number {
  return Math.round(Math.min(1, Math.max(0, linearToSrgb(linear))) * 255)
}

function buildBaseImage(target: Float32Array, resolution: number): Uint8ClampedArray {
  const base = new Uint8ClampedArray(resolution * resolution * 4)
  for (let index = 0; index < resolution * resolution; index++) {
    base[index * 4] = toSrgbByte(target[index * 3])
    base[index * 4 + 1] = toSrgbByte(target[index * 3 + 1])
    base[index * 4 + 2] = toSrgbByte(target[index * 3 + 2])
    base[index * 4 + 3] = 255
  }
  return base
}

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

export function MaskBrush({ target, resolution, initialWeights, onWeightsChange }: MaskBrushProps) {
  const [toolValue, setToolValue] = useState(4)
  const [brushRadius, setBrushRadius] = useState(Math.max(2, Math.round(resolution / 20)))
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const weightsRef = useRef<Float32Array | null>(null)
  const baseRef = useRef<Uint8ClampedArray | null>(null)
  weightsRef.current ??= initialWeights ? initialWeights.slice() : circleWeights(resolution)
  baseRef.current ??= buildBaseImage(target, resolution)
  const lastPointRef = useRef<{ x: number; y: number } | null>(null)

  const redraw = useCallback(() => {
    const context = canvasRef.current?.getContext('2d')
    if (!context) return
    if (!baseRef.current || !weightsRef.current) return
    context.putImageData(renderWithOverlay(baseRef.current, weightsRef.current), 0, 0)
  }, [])

  useEffect(() => {
    baseRef.current = buildBaseImage(target, resolution)
    weightsRef.current = initialWeights ? initialWeights.slice() : circleWeights(resolution)
    redraw()
  }, [target, resolution, initialWeights, redraw])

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
    if (weightsRef.current) onWeightsChange(weightsRef.current.slice())
  }

  const handleReset = () => {
    weightsRef.current = circleWeights(resolution)
    redraw()
    onWeightsChange(weightsRef.current.slice())
  }

  const handleRadiusChange = (event: ChangeEvent<HTMLInputElement>) => {
    setBrushRadius(Number(event.target.value))
  }

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {tools.map((tool) => (
          <button
            key={tool.label}
            type="button"
            aria-pressed={toolValue === tool.value}
            onClick={() => setToolValue(tool.value)}
            style={{ fontWeight: toolValue === tool.value ? 700 : 400 }}
          >
            {tool.label}
          </button>
        ))}
        <button type="button" onClick={handleReset}>
          Alles zurücksetzen
        </button>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span>Pinselgröße</span>
        <input
          type="range"
          min={1}
          max={Math.max(2, Math.round(resolution / 4))}
          step={1}
          value={brushRadius}
          onChange={handleRadiusChange}
          style={{ flex: 1 }}
        />
      </label>
      <canvas
        ref={canvasRef}
        width={resolution}
        height={resolution}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        style={{ width: '100%', maxWidth: 640, aspectRatio: '1 / 1', touchAction: 'none', cursor: 'crosshair', alignSelf: 'center' }}
      />
      <p style={{ margin: 0, fontSize: 14 }}>
        Grün: wichtig (4x). Rot: unwichtig (0,25x). Radierer setzt auf normal zurück.
      </p>
    </section>
  )
}
