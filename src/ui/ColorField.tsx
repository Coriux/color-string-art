import { useState } from 'react'
import { Pipette } from './Pipette.tsx'

interface ColorFieldProps {
  label: string
  hex: string
  onChange: (hex: string) => void
}

const hexPattern = /^#[0-9a-fA-F]{6}$/

export function ColorField({ label, hex, onChange }: ColorFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const [isPipetteOpen, setIsPipetteOpen] = useState(false)
  const isInvalid = draft !== null && !hexPattern.test(draft)

  const handleTextChange = (text: string) => {
    setDraft(text)
    if (hexPattern.test(text)) onChange(text.toUpperCase())
  }

  const handleValue = (value: string) => {
    setDraft(null)
    onChange(value.toUpperCase())
  }

  return (
    <div className="color-field">
      <input
        type="color"
        aria-label={`${label} color picker`}
        value={hex.toLowerCase()}
        onChange={(event) => handleValue(event.target.value)}
      />
      <input
        type="text"
        aria-label={`${label} Hex`}
        value={draft ?? hex}
        maxLength={7}
        size={8}
        onChange={(event) => handleTextChange(event.target.value)}
        onBlur={() => setDraft(null)}
      />
      <button type="button" className="button-small" onClick={() => setIsPipetteOpen((open) => !open)}>
        Pipette
      </button>
      {isInvalid && (
        <span role="alert" className="banner banner-danger">
          Invalid color value
        </span>
      )}
      {isPipetteOpen && <Pipette onPick={handleValue} />}
    </div>
  )
}
