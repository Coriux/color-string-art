import { useEffect, useMemo, useRef, useState } from 'react'
import { hexToLinearRgb } from '../engine/color.ts'
import { pinAngle } from '../engine/geometry.ts'
import { renderPreview } from '../engine/preview.ts'
import type { LayerSequence } from '../engine/types.ts'
import { pinLabel } from '../domain/pinNumbering.ts'
import type { Project } from '../domain/project.ts'
import { announce, layerName } from '../domain/spinSteps.ts'
import type { SpinStep } from '../domain/spinSteps.ts'
import { createSpeaker } from '../platform/speaker.ts'
import { keepScreenAwake } from '../platform/wakeLock.ts'
import { downloadProject } from './projectFile.ts'
import type { SpinSource } from './spinSource.ts'
import { useSpinController } from './useSpinController.ts'

interface SpinModeProps {
  project: Project
  source: SpinSource
  getLatestProject: () => Project | undefined
  onProjectChange: (changes: Partial<Project>) => void
}

const missingThreadHex = '#888888'
const previewResolution = 400
const labelMarkerInterval = 20
const presetBlockSizes = [1, 5, 10]
const freeBlockSizeValue = 'free'

const directionText = { cw: '↻ clockwise', ccw: '↺ counterclockwise' }

const textEntryInputTypes = ['text', 'number', 'search', 'email', 'url', 'tel', 'password']

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLTextAreaElement || target.isContentEditable) return true
  return target instanceof HTMLInputElement && textEntryInputTypes.includes(target.type)
}

const isArrowKeyControl = (target: EventTarget | null): boolean =>
  target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type === 'range')

const strungSoFar = (sequences: LayerSequence[], steps: SpinStep[], position: number): LayerSequence[] => {
  const completedWraps = sequences.map(() => 0)
  steps.slice(0, position).forEach((step) => {
    if (step.kind === 'wrap') completedWraps[step.layer] += 1
  })
  return sequences.map((sequence, layer) => ({ start: sequence.start, steps: sequence.steps.slice(0, completedWraps[layer]) }))
}

export function SpinMode({ project, source, getLatestProject, onProjectChange }: SpinModeProps) {
  const { threads, frame, numbering } = source
  const speaker = useMemo(() => createSpeaker(), [])
  const { state, steps, dispatch } = useSpinController(source, getLatestProject, onProjectChange, speaker)
  const [, setVoicesVersion] = useState(0)
  const [isFreeBlockSize, setIsFreeBlockSize] = useState(!presetBlockSizes.includes(state.blockSize))
  const [blockSizeDraft, setBlockSizeDraft] = useState(String(state.blockSize))
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sequences = source.result.sequences

  useEffect(() => {
    let release: (() => void) | undefined
    let unmounted = false
    keepScreenAwake().then((releaseLock) => {
      if (unmounted) releaseLock()
      else release = releaseLock
    })
    return () => {
      unmounted = true
      release?.()
    }
  }, [])

  useEffect(() => {
    const synth = globalThis.speechSynthesis
    if (!synth) return
    const refresh = () => setVoicesVersion((version) => version + 1)
    synth.addEventListener('voiceschanged', refresh)
    return () => synth.removeEventListener('voiceschanged', refresh)
  }, [])

  useEffect(() => {
    const isActivationKey = (event: KeyboardEvent) => event.key === ' ' || event.key === 'Enter'
    const handleKey = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return
      if (isActivationKey(event)) {
        event.preventDefault()
        if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
      }
      if (event.key === 'ArrowLeft' && isArrowKeyControl(event.target)) event.preventDefault()
      if (event.repeat) return
      if (event.key === ' ') dispatch({ type: 'next' })
      else if (event.key === 'ArrowLeft') dispatch({ type: 'back' })
      else if (event.key === 'b' || event.key === 'B') dispatch({ type: 'toggleBookmark' })
      else if (event.key === 'p' || event.key === 'P') dispatch({ type: 'pause' })
      else if (event.key === 'Enter') dispatch({ type: 'confirmColor' })
    }
    const handleKeyUp = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return
      if (isActivationKey(event)) event.preventDefault()
    }
    window.addEventListener('keydown', handleKey)
    window.addEventListener('keyup', handleKeyUp)
    return () => {
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('keyup', handleKeyUp)
    }
  }, [dispatch])

  useEffect(() => {
    const frameHandle = requestAnimationFrame(() => {
      const canvas = canvasRef.current
      const context = canvas?.getContext('2d')
      if (!canvas || !context) return
      const pixels = renderPreview(
        strungSoFar(sequences, steps, state.position),
        sequences.map((_, layer) => hexToLinearRgb(threads[layer]?.hex ?? missingThreadHex)),
        hexToLinearRgb(project.background),
        frame,
        previewResolution,
      )
      canvas.width = previewResolution
      canvas.height = previewResolution
      context.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, previewResolution, previewResolution), 0, 0)
      context.fillStyle = '#444444'
      context.font = '10px sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      const markerRadius = previewResolution / 2 - 12
      for (let pin = 0; pin < frame.pinCount; pin++) {
        const label = pinLabel(pin, numbering, frame.pinCount)
        if (label % labelMarkerInterval !== 0) continue
        const angle = pinAngle(pin, frame.pinCount)
        context.fillText(
          String(label),
          previewResolution / 2 + markerRadius * Math.cos(angle),
          previewResolution / 2 + markerRadius * Math.sin(angle),
        )
      }
    })
    return () => cancelAnimationFrame(frameHandle)
  }, [sequences, steps, state.position, threads, project.background, frame, numbering])

  const nonEmptyLayers = sequences.map((sequence, layer) => ({ sequence, layer })).filter(({ sequence }) => sequence.steps.length > 0)
  const upcomingStep: SpinStep | undefined = steps[state.position]
  const shownStep: SpinStep | undefined = state.position > 0 ? steps[state.position - 1] : steps[0]
  const isFinished = state.position >= steps.length
  const layerRank = shownStep ? nonEmptyLayers.findIndex(({ layer }) => layer === shownStep.layer) + 1 : 0
  const stepProgress =
    shownStep?.kind === 'wrap' ? `${shownStep.indexInLayer} / ${shownStep.totalInLayer}` : `0 / ${sequences[shownStep?.layer ?? 0]?.steps.length ?? 0}`
  const showWarning = !speaker.available || !speaker.matchingVoice

  const changeBlockSizeSelection = (value: string) => {
    if (value === freeBlockSizeValue) {
      setIsFreeBlockSize(true)
      setBlockSizeDraft(String(state.blockSize))
      return
    }
    setIsFreeBlockSize(false)
    setBlockSizeDraft(value)
    dispatch({ type: 'setBlockSize', size: Number(value) })
  }

  return (
    <section className="spin-mode">
      {showWarning && (
        <p role="alert" className="banner banner-warning spin-warning">
          No English voice available – announcements may be missing. The display still works.
        </p>
      )}
      <header className="spin-header">
        <h2>
          {shownStep && (
            <span
              className="swatch"
              aria-hidden="true"
              style={{ background: threads[shownStep.layer]?.hex ?? missingThreadHex }}
            />
          )}
          Color {layerRank}/{nonEmptyLayers.length}: {shownStep ? layerName(threads, shownStep.layer) : ''}
        </h2>
        <p className="spin-step-progress">Step {stepProgress}</p>
      </header>
      {state.awaitingColorConfirm && upcomingStep && (
        <div role="status" className="spin-color-banner">
          <strong>{announce(upcomingStep, 'long')}</strong>
          <p className="spin-color-banner-hint">Enter = confirm</p>
          <button type="button" className="button-primary" onClick={() => dispatch({ type: 'confirmColor' })}>
            Confirm color change
          </button>
        </div>
      )}
      <div
        className="spin-click-area"
        role="button"
        tabIndex={-1}
        aria-label="Next step"
        onClick={() => dispatch({ type: 'next' })}
      >
        {shownStep ? (
          <>
            <p className="spin-pin-number">{shownStep.kind === 'wrap' ? shownStep.pinLabel : shownStep.startPinLabel}</p>
            <p className="spin-direction">{shownStep.kind === 'wrap' ? directionText[shownStep.direction] : 'Start pin'}</p>
            {isFinished && state.position > 0 && <p className="spin-done">Done – all colors strung.</p>}
          </>
        ) : null}
      </div>
      <div className="spin-controls">
        <button type="button" onClick={() => dispatch({ type: 'back' })}>
          Back
        </button>
        <button type="button" className="button-primary" onClick={() => dispatch({ type: 'next' })}>
          Next
        </button>
        <button type="button" onClick={() => dispatch({ type: 'pause' })}>
          Pause
        </button>
        <button type="button" disabled={state.position === 0} onClick={() => dispatch({ type: 'toggleBookmark' })}>
          {state.bookmarks.includes(state.position) ? 'Remove bookmark' : 'Add bookmark'}
        </button>
        <label>
          Block size
          <select
            value={isFreeBlockSize ? freeBlockSizeValue : String(state.blockSize)}
            onChange={(event) => {
              changeBlockSizeSelection(event.target.value)
              event.target.blur()
            }}
          >
            {presetBlockSizes.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
            <option value={freeBlockSizeValue}>custom</option>
          </select>
        </label>
        {isFreeBlockSize && (
          <input
            type="number"
            min={1}
            aria-label="Custom block size"
            value={blockSizeDraft}
            onChange={(event) => {
              setBlockSizeDraft(event.target.value)
              const size = Number(event.target.value)
              if (event.target.value.trim() !== '' && Number.isInteger(size) && size >= 1) dispatch({ type: 'setBlockSize', size })
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
          />
        )}
        <label>
          Tempo: {(state.tempoMs / 1000).toFixed(1)} s
          <input
            type="range"
            min={0.3}
            max={3}
            step={0.1}
            value={state.tempoMs / 1000}
            onChange={(event) => {
              dispatch({ type: 'setTempo', ms: Math.round(Number(event.target.value) * 1000) })
              event.target.blur()
            }}
          />
        </label>
      </div>
      <p className="spin-hints">
        <span>
          <kbd>Space</kbd> next
        </span>
        <span>
          <kbd>←</kbd> back
        </span>
        <span>
          <kbd>B</kbd> bookmark
        </span>
        <span>
          <kbd>P</kbd> pause
        </span>
      </p>
      {state.bookmarks.length > 0 && (
        <ul className="spin-bookmarks">
          {state.bookmarks.map((bookmark) => {
            const bookmarkStep = steps[bookmark - 1]
            return (
              <li key={bookmark}>
                Step {bookmark}
                {bookmarkStep?.kind === 'wrap' ? `, pin ${bookmarkStep.pinLabel}` : ''}{' '}
                <button type="button" className="button-small" onClick={() => dispatch({ type: 'jumpTo', position: bookmark })}>
                  Jump
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="spin-preview">
        <canvas ref={canvasRef} aria-label="Strung so far" width={previewResolution} height={previewResolution} />
        <button type="button" className="button-ghost" onClick={() => downloadProject(project)}>
          Export backup
        </button>
      </div>
    </section>
  )
}
