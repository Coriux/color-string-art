import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { loadSamplePreviewStats, samplePreviewImageUrl } from './samplePreview.ts'
import type { SamplePreviewStats } from './samplePreview.ts'
import type { SampleImage } from './samples.ts'

interface SamplePreviewDialogProps {
  sample: SampleImage
  thumbnailUrl: string
  onClose: () => void
  onUsePhoto: () => void
}

const previewErrorText = 'The example result could not be loaded. Please try again later.'
const meterFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const formatMeters = (meters: number): string => `${meterFormat.format(meters)} m`
const wholeMeterFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const settingsNote = ({ colors, budgetMeters, pins }: SamplePreviewStats['settings']): string =>
  `Precomputed with default settings: auto palette (${colors} colors), thread length up to ${wholeMeterFormat.format(budgetMeters)} m, ${pins} pins.`
const focusableSelector = 'button, [href], input, [tabindex]:not([tabindex="-1"])'

export function SamplePreviewDialog({ sample, thumbnailUrl, onClose, onUsePhoto }: SamplePreviewDialogProps) {
  const [stats, setStats] = useState<SamplePreviewStats | null>(null)
  const [hasFailed, setHasFailed] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = `sample-preview-title-${sample.id}`

  useEffect(() => {
    let isCurrent = true
    loadSamplePreviewStats(sample).then(
      (loaded) => {
        if (isCurrent) setStats(loaded)
      },
      () => {
        if (isCurrent) setHasFailed(true)
      },
    )
    return () => {
      isCurrent = false
    }
  }, [sample])

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab' || !dialogRef.current) return
    const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(focusableSelector))
    if (focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const totalMeters = stats ? stats.metersPerLayer.reduce((sum, meters) => sum + meters, 0) : 0

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <h2 id={titleId} className="dialog-title">
          Example result: {sample.title}
        </h2>
        {!stats && !hasFailed && <p className="hint-text">Loading example…</p>}
        {hasFailed && (
          <p role="alert" className="banner banner-danger">
            {previewErrorText}
          </p>
        )}
        {stats && (
          <>
            <div className="dialog-images">
              <img
                className="dialog-original"
                src={thumbnailUrl}
                alt={`Original photo: ${sample.title}`}
                width={120}
                height={120}
              />
              <img
                className="dialog-result"
                src={samplePreviewImageUrl(sample)}
                alt={`Precomputed string art preview: ${sample.title}`}
              />
            </div>
            <ul className="dialog-palette">
              {stats.palette.map((thread, layer) => (
                <li key={thread.id}>
                  <span className="swatch" aria-hidden="true" style={{ background: thread.hex }} />
                  <span>{thread.name}</span>
                  <span className="dialog-palette-meters">{formatMeters(stats.metersPerLayer[layer])}</span>
                </li>
              ))}
            </ul>
            <p>Total: {formatMeters(totalMeters)}</p>
            <p className="stat-line">Mean coverage: {(stats.meanCoverage * 100).toFixed(1)} %</p>
            <p className="hint-text">{settingsNote(stats.settings)}</p>
          </>
        )}
        <div className="dialog-actions">
          <button type="button" className="button-primary" onClick={onUsePhoto}>
            Use this photo
          </button>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
