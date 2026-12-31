import { useEffect, useRef } from 'react'
import { adjustmentKeys, adjustmentLimits, applyAdjustments, neutralAdjustments, withAdjustment } from '../domain/imageAdjustments.ts'
import type { AdjustmentKey, ImageAdjustments } from '../domain/imageAdjustments.ts'
import { drawTarget } from './targetImage.ts'

interface AdjustStepProps {
  target: Float32Array
  resolution: number
  adjustments: ImageAdjustments
  onAdjustmentsChange: (adjustments: ImageAdjustments) => void
}

interface SliderText {
  label: string
  unit: string
  hint: string
}

const sliderTexts: Record<AdjustmentKey, SliderText> = {
  whitePoint: { label: 'White point', unit: '%', hint: 'Turns light backgrounds into free cardboard' },
  blackPoint: { label: 'Black point', unit: '%', hint: 'Turns dark shadows into solid black' },
  brightness: { label: 'Brightness', unit: '', hint: 'Lightens or darkens the whole photo' },
  contrast: { label: 'Contrast', unit: '', hint: 'Clearer separation of light and dark' },
  saturation: { label: 'Saturation', unit: '', hint: 'Stronger thread colors' },
}

const previewDelayMs = 80
const disabledHint = 'Switch on to adjust the photo. Brush, Colors and Compute then use the adjusted photo.'

const formatValue = (value: number, unit: string): string => `${value > 0 && unit === '' ? '+' : ''}${value}${unit === '' ? '' : ` ${unit}`}`

export function AdjustStep({ target, resolution, adjustments, onAdjustmentsChange }: AdjustStepProps) {
  const beforeCanvasRef = useRef<HTMLCanvasElement>(null)
  const afterCanvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    drawTarget(beforeCanvasRef.current, target, resolution)
  }, [target, resolution])

  useEffect(() => {
    const timer = window.setTimeout(
      () => drawTarget(afterCanvasRef.current, applyAdjustments(target, adjustments), resolution),
      previewDelayMs,
    )
    return () => window.clearTimeout(timer)
  }, [target, resolution, adjustments])

  const isOff = !adjustments.enabled

  return (
    <section className="split-layout">
      <div className="split-side card">
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={adjustments.enabled}
            onChange={(event) => onAdjustmentsChange({ ...adjustments, enabled: event.target.checked })}
          />
          <span>Enable adjustments</span>
        </label>
        {isOff && <p className="hint-text">{disabledHint}</p>}
        {adjustmentKeys.map((key) => {
          const text = sliderTexts[key]
          const inputId = `adjust-${key}`
          return (
            <div key={key} className="adjust-slider">
              <div className="adjust-slider-header">
                <label htmlFor={inputId} className="adjust-slider-label">
                  {text.label}
                </label>
                <output htmlFor={inputId} className="adjust-slider-value">
                  {formatValue(adjustments[key], text.unit)}
                </output>
                <button
                  type="button"
                  className="button-ghost button-small"
                  aria-label={`Reset ${text.label}`}
                  disabled={isOff || adjustments[key] === neutralAdjustments[key]}
                  onClick={() => onAdjustmentsChange({ ...adjustments, [key]: neutralAdjustments[key] })}
                >
                  Reset
                </button>
              </div>
              <input
                id={inputId}
                type="range"
                min={adjustmentLimits[key].min}
                max={adjustmentLimits[key].max}
                step={1}
                value={adjustments[key]}
                disabled={isOff}
                onChange={(event) => onAdjustmentsChange(withAdjustment(adjustments, key, Number(event.target.value)))}
              />
              <p className="hint-text">{text.hint}</p>
            </div>
          )
        })}
        <button
          type="button"
          className="button-ghost"
          disabled={isOff}
          onClick={() => onAdjustmentsChange({ ...neutralAdjustments, enabled: adjustments.enabled })}
        >
          Reset all
        </button>
      </div>
      <div className="split-main">
        <div className="adjust-compare">
          <figure className="canvas-frame adjust-figure">
            <canvas ref={beforeCanvasRef} className="work-canvas adjust-canvas" width={resolution} height={resolution} aria-label="Before" />
            <figcaption className="hint-text">Before</figcaption>
          </figure>
          <figure className="canvas-frame adjust-figure">
            <canvas ref={afterCanvasRef} className="work-canvas adjust-canvas" width={resolution} height={resolution} aria-label="After" />
            <figcaption className="hint-text">After</figcaption>
          </figure>
        </div>
      </div>
    </section>
  )
}
