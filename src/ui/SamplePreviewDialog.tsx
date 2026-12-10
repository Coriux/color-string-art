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
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 10,
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        style={{
          background: '#ffffff',
          color: '#111111',
          maxWidth: 720,
          width: '100%',
          maxHeight: '100%',
          overflow: 'auto',
          padding: 16,
          borderRadius: 8,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <h2 id={titleId} style={{ margin: 0, fontSize: 18 }}>
          Example result: {sample.title}
        </h2>
        {!stats && !hasFailed && <p style={{ margin: 0 }}>Loading example…</p>}
        {hasFailed && <p role="alert" style={{ margin: 0 }}>{previewErrorText}</p>}
        {stats && (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
              <img src={thumbnailUrl} alt={`Original photo: ${sample.title}`} width={120} height={120} style={{ objectFit: 'cover' }} />
              <img
                src={samplePreviewImageUrl(sample)}
                alt={`Precomputed string art preview: ${sample.title}`}
                style={{ width: '100%', maxWidth: 480, aspectRatio: '1 / 1', flex: '1 1 280px' }}
              />
            </div>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {stats.palette.map((thread, layer) => (
                <li key={thread.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    aria-hidden="true"
                    style={{ width: 16, height: 16, background: thread.hex, border: '1px solid #888888', display: 'inline-block' }}
                  />
                  <span>{thread.name}</span>
                  <span style={{ marginLeft: 'auto' }}>{formatMeters(stats.metersPerLayer[layer])}</span>
                </li>
              ))}
            </ul>
            <p style={{ margin: 0 }}>Total: {formatMeters(totalMeters)}</p>
            <p style={{ margin: 0 }}>Mean coverage: {(stats.meanCoverage * 100).toFixed(1)} %</p>
            <p style={{ margin: 0, fontSize: 13 }}>
              Precomputed with default settings: auto palette (4 colors), 3,000 m budget, 288 pins.
            </p>
          </>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" onClick={onUsePhoto}>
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
