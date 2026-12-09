import { useEffect, useRef, useState } from 'react'
import { hexToLinearRgb } from '../engine/color.ts'
import { renderPreview } from '../engine/preview.ts'
import type { SolveProgress, SolveResult } from '../engine/solver.ts'
import type { ErrorMetric, FrameConfig, LayerSequence } from '../engine/types.ts'
import { hasSpinProgress, isResultCurrent, withNewResult } from '../domain/project.ts'
import type { Project } from '../domain/project.ts'
import { SolveCancelledError, startSolve } from '../worker/solverClient.ts'

interface ComputeStepProps {
  project: Project
  target: Float32Array
  weights: Float32Array
  onProjectChange: (project: Project) => void
  onRunningChange: (isRunning: boolean) => void
}

const metersPerCone = 4570
const denseCoverageLimit = 0.85
const livePreviewResolution = 600
const resultPreviewResolution = 1000

const stopReasonTexts: Record<SolveResult['stoppedBecause'], string> = {
  noGain: 'Keine Verbesserung mehr',
  budget: 'Budget erreicht',
  cancelled: 'Abgebrochen',
}

const recomputeConfirmText =
  'Für die bisherige Folge gibt es Spann-Fortschritt. Neu berechnen legt eine neue Folge an; die bisherige Folge wird mit ihrem Fortschritt archiviert und bleibt im Spann-Modus wählbar. Fortfahren?'

const percent = (share: number) => `${(share * 100).toFixed(1)} %`

const parseOptionalBudget = (text: string): number | undefined => {
  const value = Number(text.replace(',', '.'))
  return text.trim() === '' || !Number.isFinite(value) || value <= 0 ? undefined : value
}

function drawPreview(
  canvas: HTMLCanvasElement | null,
  sequences: LayerSequence[],
  project: Project,
  resolution: number,
) {
  const context = canvas?.getContext('2d')
  if (!canvas || !context) return
  const frame: FrameConfig = project.frame
  const pixels = renderPreview(
    sequences,
    project.threads.map((thread) => hexToLinearRgb(thread.hex)),
    hexToLinearRgb(project.background),
    frame,
    resolution,
  )
  canvas.width = resolution
  canvas.height = resolution
  context.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, resolution, resolution), 0, 0)
}

export function ComputeStep({ project, target, weights, onProjectChange, onRunningChange }: ComputeStepProps) {
  const [isRunning, setIsRunning] = useState(false)
  const [progress, setProgress] = useState<SolveProgress | null>(null)
  const [stopReason, setStopReason] = useState<SolveResult['stoppedBecause'] | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const liveCanvasRef = useRef<HTMLCanvasElement>(null)
  const resultCanvasRef = useRef<HTMLCanvasElement>(null)
  const cancelRef = useRef<(() => void) | null>(null)
  const pendingProgressRef = useRef<SolveProgress | null>(null)
  const frameRequestRef = useRef<number | null>(null)
  const projectRef = useRef(project)
  projectRef.current = project

  useEffect(
    () => () => {
      cancelRef.current?.()
      if (frameRequestRef.current !== null) cancelAnimationFrame(frameRequestRef.current)
    },
    [],
  )

  useEffect(() => {
    onRunningChange(isRunning)
  }, [isRunning, onRunningChange])

  useEffect(() => () => onRunningChange(false), [onRunningChange])

  const result = project.result
  const resultIsCurrent = isResultCurrent(project)

  useEffect(() => {
    if (result && resultIsCurrent && !isRunning) drawPreview(resultCanvasRef.current, result.sequences, project, resultPreviewResolution)
  }, [result, resultIsCurrent, isRunning, project.threads, project.background, project.frame])

  const scheduleLiveDraw = (next: SolveProgress) => {
    pendingProgressRef.current = next
    if (frameRequestRef.current !== null) return
    frameRequestRef.current = requestAnimationFrame(() => {
      frameRequestRef.current = null
      const latest = pendingProgressRef.current
      if (latest) drawPreview(liveCanvasRef.current, latest.sequences, projectRef.current, livePreviewResolution)
    })
  }

  const handleTotalBudgetChange = (text: string) => {
    const value = Number(text.replace(',', '.'))
    if (Number.isFinite(value) && value > 0) onProjectChange({ ...project, totalBudgetMeters: value })
  }

  const handleLayerBudgetChange = (index: number, text: string) => {
    const budgets = project.threads.map((_, layer) => project.layerBudgetMeters[layer])
    budgets[index] = parseOptionalBudget(text)
    onProjectChange({ ...project, layerBudgetMeters: budgets })
  }

  const handleMetricChange = (metric: ErrorMetric) => onProjectChange({ ...project, metric })

  const handleStart = async () => {
    const resultHasSpinProgress = result !== undefined && hasSpinProgress(project.progressBySequencesHash[result.sequencesHash])
    if (resultHasSpinProgress && !window.confirm(recomputeConfirmText)) return
    setIsRunning(true)
    setErrorMessage(null)
    setStopReason(null)
    setProgress(null)
    const run = startSolve(
      {
        frame: project.frame,
        layerColors: project.threads.map((thread) => hexToLinearRgb(thread.hex)),
        background: hexToLinearRgb(project.background),
        target,
        weights,
        metric: project.metric,
        totalBudgetMeters: project.totalBudgetMeters,
        layerBudgetMeters: project.threads.map((_, layer) => project.layerBudgetMeters[layer]),
      },
      (next) => {
        setProgress(next)
        scheduleLiveDraw(next)
      },
    )
    cancelRef.current = run.cancel
    try {
      const solved = await run.result
      setStopReason(solved.stoppedBecause)
      onProjectChange(withNewResult(projectRef.current, solved))
    } catch (error) {
      if (error instanceof SolveCancelledError) setStopReason('cancelled')
      else setErrorMessage(error instanceof Error ? error.message : 'Die Berechnung ist fehlgeschlagen.')
    } finally {
      cancelRef.current = null
      setIsRunning(false)
    }
  }

  const totalLines = result?.linesPerLayer.reduce((sum, lines) => sum + lines, 0) ?? 0
  const totalMeters = result?.metersPerLayer.reduce((sum, meters) => sum + meters, 0) ?? 0

  return (
    <section className="step-panel">
      <div className="field-grid">
        <label>
          <span>Gesamtbudget (m)</span>
          <input
            type="number"
            min={1}
            step="any"
            defaultValue={project.totalBudgetMeters}
            disabled={isRunning}
            onChange={(event) => handleTotalBudgetChange(event.target.value)}
          />
        </label>
        {project.threads.map((thread, index) => (
          <label key={thread.id}>
            <span>Budget {thread.name} (m, optional)</span>
            <input
              type="number"
              min={1}
              step="any"
              defaultValue={project.layerBudgetMeters[index] ?? ''}
              disabled={isRunning}
              onChange={(event) => handleLayerBudgetChange(index, event.target.value)}
            />
          </label>
        ))}
        <label>
          <span>Fehlermetrik</span>
          <select
            value={project.metric}
            disabled={isRunning}
            onChange={(event) => handleMetricChange(event.target.value as ErrorMetric)}
          >
            <option value="linearRgb">Linear RGB</option>
            <option value="oklab">OKLab</option>
          </select>
        </label>
      </div>
      <div className="button-row">
        <button type="button" onClick={handleStart} disabled={isRunning || project.threads.length === 0}>
          {result ? 'Neu berechnen' : 'Berechnung starten'}
        </button>
        <button type="button" onClick={() => cancelRef.current?.()} disabled={!isRunning}>
          Abbrechen
        </button>
      </div>
      {errorMessage && <p role="alert">{errorMessage}</p>}
      {stopReason && <p role="status">{stopReasonTexts[stopReason]}</p>}
      {(isRunning || (stopReason === 'cancelled' && progress)) && (
        <div>
          <p>{progress ? `${progress.lines} Linien berechnet` : 'Berechnung läuft ...'}</p>
          <canvas ref={liveCanvasRef} className="preview-canvas" />
        </div>
      )}
      {result && !isRunning && !resultIsCurrent && (
        <p role="alert">Farben, Hintergrund oder Felge geändert – bitte neu berechnen.</p>
      )}
      {result && !isRunning && resultIsCurrent && (
        <div>
          <canvas ref={resultCanvasRef} className="preview-canvas" />
          <table className="result-table">
            <thead>
              <tr>
                <th>Farbe</th>
                <th>Linien</th>
                <th>Meter</th>
                <th>Konen-Anteil</th>
              </tr>
            </thead>
            <tbody>
              {project.threads.map((thread, index) => (
                <tr key={thread.id}>
                  <td>{thread.name}</td>
                  <td>{result.linesPerLayer[index]}</td>
                  <td>{result.metersPerLayer[index].toFixed(1)}</td>
                  <td>{percent(result.metersPerLayer[index] / metersPerCone)}</td>
                </tr>
              ))}
              <tr>
                <th>Gesamt</th>
                <th>{totalLines}</th>
                <th>{totalMeters.toFixed(1)}</th>
                <th>{percent(totalMeters / metersPerCone)}</th>
              </tr>
            </tbody>
          </table>
          <p>Mittlere Deckung: {(result.meanCoverage * 100).toFixed(1)} %</p>
          {result.meanCoverage > denseCoverageLimit && <p role="alert">sehr dicht – Farben vermischen sich</p>}
        </div>
      )}
    </section>
  )
}
