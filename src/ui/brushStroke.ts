import { useRef } from 'react'
import type { PointerEvent } from 'react'

export interface BrushStrokeOptions {
  resolution: number
  radius: number
  paintAt: (x: number, y: number) => void
  onStrokeChange: () => void
  onStrokeEnd: () => void
}

export interface BrushStrokeHandlers {
  onPointerDown: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerMove: (event: PointerEvent<HTMLCanvasElement>) => void
  onPointerUp: () => void
  onPointerCancel: () => void
}

export function useBrushStroke({ resolution, radius, paintAt, onStrokeChange, onStrokeEnd }: BrushStrokeOptions): BrushStrokeHandlers {
  const lastPointRef = useRef<{ x: number; y: number } | null>(null)

  const toImagePoint = (event: PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * resolution - 0.5,
      y: ((event.clientY - bounds.top) / bounds.height) * resolution - 0.5,
    }
  }

  const paintTo = (point: { x: number; y: number }) => {
    const previous = lastPointRef.current ?? point
    const distance = Math.hypot(point.x - previous.x, point.y - previous.y)
    const steps = Math.max(1, Math.ceil(distance / Math.max(1, radius / 2)))
    for (let step = 1; step <= steps; step++) {
      const share = step / steps
      paintAt(previous.x + (point.x - previous.x) * share, previous.y + (point.y - previous.y) * share)
    }
    lastPointRef.current = point
    onStrokeChange()
  }

  const endStroke = () => {
    if (!lastPointRef.current) return
    lastPointRef.current = null
    onStrokeEnd()
  }

  return {
    onPointerDown(event) {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      lastPointRef.current = null
      paintTo(toImagePoint(event))
    },
    onPointerMove(event) {
      if (!lastPointRef.current) return
      paintTo(toImagePoint(event))
    },
    onPointerUp: endStroke,
    onPointerCancel: endStroke,
  }
}
