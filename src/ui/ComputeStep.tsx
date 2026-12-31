import { useEffect, useRef, useState } from 'react'
import { hexToLinearRgb } from '../engine/color.ts'
import { renderPreview } from '../engine/preview.ts'
import type { SolveProgress, SolveResult } from '../engine/solver.ts'
import type { ErrorMetric, FrameConfig, LayerSequence, Thread } from '../engine/types.ts'
import { hasSecondaryInputChanged, hasSpinProgress, isResultCurrent, withNewResult } from '../domain/project.ts'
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
  noGain: 'No further improvement',
  budget: 'Budget reached',
  cancelled: 'Cancelled',
}

const recomputeConfirmText =
  'This sequence already has stringing progress. Recomputing creates a new sequence; the current one is archived with its progress and stays selectable in String mode. Continue?'

const staleSecondaryInputsText = 'Crop, adjustments, mask, focus mode, metric or budgets changed since this result was computed – recompute to apply.'

const percent = (share: number) => `${(share * 100).toFixed(1)}%`

const parseOptionalBudget = (text: string): number | undefined => {
  const value = Number(text)
  return text.trim() === '' || !Number.isFinite(value) || value <= 0 ? undefined : value
}

interface PreviewInputs {
  threads: Thread[]
  background: string
  frame: FrameConfig
}

function drawPreview(
  canvas: HTMLCanvasElement | null,
  sequences: LayerSequence[],
  { threads, background, frame }: PreviewInputs,
  resolution: number,
) {
  const context = canvas?.getContext('2d')
  if (!canvas || !context) return
  const pixels = renderPreview(
    sequences,
    threads.map((thread) => hexToLinearRgb(thread.hex)),
    hexToLinearRgb(background),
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

  useEffect(() => {
    projectRef.current = project
  })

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
  const secondaryInputChanged = hasSecondaryInputChanged(project)

  useEffect(() => {
    if (result && resultIsCurrent && !isRunning) {
      drawPreview(
        resultCanvasRef.current,
        result.sequences,
        { threads: project.threads, background: project.background, frame: project.frame },
        resultPreviewResolution,
      )
    }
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
    const value = Number(text)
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
    try {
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
      const solved = await run.result
      setStopReason(solved.stoppedBecause)
      onProjectChange(withNewResult(projectRef.current, solved))
    } catch (error) {
      if (error instanceof SolveCancelledError) setStopReason('cancelled')
      else setErrorMessage(error instanceof Error ? error.message : 'The computation failed.')
    } finally {
      cancelRef.current = null
      setIsRunning(false)
    }
  }

  const totalLines = result?.linesPerLayer.reduce((sum, lines) => sum + lines, 0) ?? 0
  const totalMeters = result?.metersPerLayer.reduce((sum, meters) => sum + meters, 0) ?? 0

  const isLivePreviewShown = isRunning || (stopReason === 'cancelled' && progress !== null)
  const isResultShown = result !== undefined && !isRunning && resultIsCurrent
  const hasPreview = isLivePreviewShown || isResultShown

  return (
    <section className={hasPreview ? 'split-layout' : 'step-panel'}>
      <div className="split-side card">
        <div className="stack">
          <label>
            <span>Total budget (m)</span>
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
            <span>Error metric</span>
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
          <button type="button" className="button-primary" onClick={handleStart} disabled={isRunning || project.threads.length === 0}>
            {result ? 'Recompute' : 'Start computation'}
          </button>
          <button type="button" onClick={() => cancelRef.current?.()} disabled={!isRunning}>
            Cancel
          </button>
        </div>
        {errorMessage && (
          <p role="alert" className="banner banner-danger">
            {errorMessage}
          </p>
        )}
        {stopReason && (
          <p role="status" className="banner">
            {stopReasonTexts[stopReason]}
          </p>
        )}
        {result && !isRunning && !resultIsCurrent && (
          <p role="alert" className="banner banner-warning">
            Colors, background or rim changed – please recompute.
          </p>
        )}
        {result && !isRunning && resultIsCurrent && secondaryInputChanged && (
          <p role="status" className="banner banner-warning">
            {staleSecondaryInputsText}
          </p>
        )}
        {result && !isRunning && resultIsCurrent && result.meanCoverage > denseCoverageLimit && (
          <p role="alert" className="banner banner-warning">
            very dense – colors will blend
          </p>
        )}
      </div>
      {hasPreview && (
        <div className="split-main">
          {isLivePreviewShown && (
            <div className="stack">
              <p className="progress-line">{progress ? `${progress.lines} lines computed` : 'Computing ...'}</p>
              <div className="canvas-frame">
                <canvas ref={liveCanvasRef} className="preview-canvas" />
              </div>
            </div>
          )}
          {isResultShown && (
            <div className="stack">
              <div className="canvas-frame">
                <canvas ref={resultCanvasRef} className="preview-canvas" />
              </div>
              <div className="card table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Color</th>
                      <th className="numeric">Lines</th>
                      <th className="numeric">Meters</th>
                      <th className="numeric">Cone share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {project.threads.map((thread, index) => (
                      <tr key={thread.id}>
                        <td>{thread.name}</td>
                        <td className="numeric">{result.linesPerLayer[index]}</td>
                        <td className="numeric">{result.metersPerLayer[index].toFixed(1)}</td>
                        <td className="numeric">{percent(result.metersPerLayer[index] / metersPerCone)}</td>
                      </tr>
                    ))}
                    <tr className="total-row">
                      <th>Total</th>
                      <th className="numeric">{totalLines}</th>
                      <th className="numeric">{totalMeters.toFixed(1)}</th>
                      <th className="numeric">{percent(totalMeters / metersPerCone)}</th>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="stat-line">Mean coverage: {(result.meanCoverage * 100).toFixed(1)}%</p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
