import { useState } from 'react'
import type { FrameConfig } from '../engine/types.ts'
import { pinLabel } from '../domain/pinNumbering.ts'
import type { PinNumbering } from '../domain/pinNumbering.ts'

interface RimSetupProps {
  frame: FrameConfig
  numbering: PinNumbering
  onChange: (change: RimChange) => void
}

export interface RimChange {
  frame: FrameConfig
  numbering: PinNumbering
}

type FrameField = 'hoopDiameterMm' | 'pinCount' | 'nailDiameterMm' | 'threadDiameterMm' | 'minPinGap'

interface FieldSpec {
  field: FrameField
  label: string
  integer: boolean
}

const fieldSpecs: FieldSpec[] = [
  { field: 'hoopDiameterMm', label: 'Diameter (mm)', integer: false },
  { field: 'pinCount', label: 'Pins', integer: true },
  { field: 'nailDiameterMm', label: 'Nail Ø (mm)', integer: false },
  { field: 'threadDiameterMm', label: 'Thread Ø (mm)', integer: false },
  { field: 'minPinGap', label: 'Minimum gap (pins)', integer: true },
]

const labelStep = 10
const hoopRadius = 1
const labelRadius = 1.09

export const validateFrame = (frame: FrameConfig): string | null => {
  const positives = [frame.hoopDiameterMm, frame.nailDiameterMm, frame.threadDiameterMm]
  if (positives.some((value) => !Number.isFinite(value) || value <= 0)) {
    return 'Diameters must be positive numbers.'
  }
  if (!Number.isInteger(frame.pinCount) || frame.pinCount < 3) {
    return 'The pin count must be a whole number of at least 3.'
  }
  if (!Number.isInteger(frame.minPinGap) || frame.minPinGap < 1) {
    return 'The minimum gap must be a whole number of at least 1.'
  }
  if (frame.minPinGap >= frame.pinCount / 2) {
    return 'The minimum gap must be smaller than half the pin count.'
  }
  return null
}

const pinAngle = (index: number, pinCount: number) => -Math.PI / 2 + (2 * Math.PI * index) / pinCount

export function RimSetup({ frame, numbering, onChange }: RimSetupProps) {
  const [drafts, setDrafts] = useState<Partial<Record<FrameField, string>>>({})
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleFieldChange = (spec: FieldSpec, text: string) => {
    setDrafts((current) => ({ ...current, [spec.field]: text }))
    const value = Number(text)
    if (text.trim() === '' || !Number.isFinite(value)) {
      setErrorMessage('Please enter a number.')
      return
    }
    const candidate = { ...frame, [spec.field]: value }
    const problem = validateFrame(candidate)
    setErrorMessage(problem)
    if (problem !== null) return
    const clampedNumbering =
      candidate.pinCount <= numbering.pinZeroIndex ? { ...numbering, pinZeroIndex: 0 } : numbering
    onChange({ frame: candidate, numbering: clampedNumbering })
  }

  const handleFieldBlur = (spec: FieldSpec) => {
    setDrafts((current) => {
      const { [spec.field]: _discarded, ...rest } = current
      return rest
    })
    setErrorMessage(null)
  }

  const pins = Array.from({ length: frame.pinCount }, (_, index) => index)

  return (
    <section className="step-panel">
      <div className="field-grid">
        {fieldSpecs.map((spec) => (
          <label key={spec.field}>
            <span>{spec.label}</span>
            <input
              type="number"
              min={0}
              step={spec.integer ? 1 : 'any'}
              value={drafts[spec.field] ?? String(frame[spec.field])}
              onChange={(event) => handleFieldChange(spec, event.target.value)}
              onBlur={() => handleFieldBlur(spec)}
            />
          </label>
        ))}
      </div>
      {errorMessage && <p role="alert">{errorMessage}</p>}
      <div className="button-row">
        <button
          type="button"
          onClick={() =>
            onChange({ frame, numbering: { ...numbering, direction: numbering.direction === 'cw' ? 'ccw' : 'cw' } })
          }
        >
          Direction: {numbering.direction === 'cw' ? 'clockwise' : 'counterclockwise'}
        </button>
        <button
          type="button"
          onClick={() => onChange({ frame, numbering: { ...numbering, firstLabel: numbering.firstLabel === 0 ? 1 : 0 } })}
        >
          Start at {numbering.firstLabel}
        </button>
      </div>
      <p>Click the pin that should start at number {numbering.firstLabel}.</p>
      <svg viewBox="-1.25 -1.25 2.5 2.5" className="rim-graphic" role="img" aria-label="Rim with pins">
        <circle cx={0} cy={0} r={hoopRadius} fill="none" stroke="#999" strokeWidth={0.004} />
        {pins.map((index) => {
          const angle = pinAngle(index, frame.pinCount)
          const isStart = index === numbering.pinZeroIndex
          const label = pinLabel(index, numbering, frame.pinCount)
          const showLabel = isStart || label % labelStep === 0
          return (
            <g key={index}>
              <circle
                data-testid={`pin-${index}`}
                cx={Math.cos(angle) * hoopRadius}
                cy={Math.sin(angle) * hoopRadius}
                r={isStart ? 0.025 : 0.0105}
                fill={isStart ? '#d6336c' : '#333'}
                style={{ cursor: 'pointer' }}
                onClick={() => onChange({ frame, numbering: { ...numbering, pinZeroIndex: index } })}
              />
              {showLabel && (
                <text
                  data-testid={`pin-label-${index}`}
                  x={Math.cos(angle) * labelRadius}
                  y={Math.sin(angle) * labelRadius}
                  fontSize={0.045}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={isStart ? '#d6336c' : '#333'}
                  pointerEvents="none"
                >
                  {label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </section>
  )
}
