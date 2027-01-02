import { useEffect, useMemo, useRef, useState } from 'react'
import { hexToLinearRgb } from '../engine/color.ts'
import { meanCoverageOf } from '../engine/layerStack.ts'
import { renderPreview } from '../engine/preview.ts'
import type { ResumeLines, SolveProgress, SolveResult } from '../engine/solver.ts'
import type { ErrorMetric, FrameConfig, LayerSequence, Thread } from '../engine/types.ts'
import { activeLines, extendedTarget, hasSecondaryInputChanged, hasSpinProgress, isResultCurrent, projectEngine, resultFrame, withNewResult, withThreadLength } from '../domain/project.ts'
import { solveRequestFor } from '../domain/solverInput.ts'
import type { Project } from '../domain/project.ts'
import { truncateResult } from '../domain/threadLength.ts'
import type { FullSolve } from '../domain/threadLength.ts'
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
const lengthPreviewResolution = 600
const lengthPreviewDelayMs = 120
const lengthSliderStep = 10

const stopReasonTexts: Record<SolveResult['stoppedBecause'], string> = {
  noGain: 'No further improvement',
  budget: 'Thread target reached',
  lineLimit: 'Line limit reached',
  cancelled: 'Cancelled',
}

const recomputeConfirmText =
  'This sequence already has stringing progress. Recomputing creates a new sequence; the current one is archived with its progress and stays selectable in String mode. Continue?'

const lengthConfirmText =
  'This sequence already has stringing progress. Changing the thread length creates a new sequence; the current one is archived with its progress and stays selectable in String mode. Continue?'

const extendConfirmText =
  'This sequence already has stringing progress. Adding thread creates a new sequence; the current one is archived with its progress and stays selectable in String mode. Continue?'

const extraThreadOptions = [
  { meters: 250, label: '+250 m' },
  { meters: 500, label: '+500 m' },
  { meters: 1000, label: '+1 km' },
]
const defaultExtraMeters = 500
const extendHint = 'Continues the computation from the current lines; the thread target grows accordingly.'

const extendBlockedHint = 'Recompute first – the inputs changed since this result.'

const legacyLengthText = 'Recompute once to change the thread length afterwards without a new computation.'

const beforeComputeText = 'Computes up to the thread target (see Advanced). Afterwards you can shorten the thread without recomputing.'

const modeTexts = {
  layered: 'Mode: Color (layered)',
  classic: 'Mode: Classic black & white',
}

const targetHints = {
  layered: 'The computation lays about this much thread and stops earlier only if more thread would not improve the picture.',
  classic: 'The classic algorithm always lays the full thread target.',
}

const metricTexts = {
  oklab: 'Perceptual compares colors the way the eye judges differences; it keeps dark areas and contrast crisp.',
  linearRgb: 'Physical light mixing blends thread colors the way light mixes when you look at the finished piece from a distance; results tend to look foggier.',
}

const staleSecondaryInputsText = 'Crop, adjustments, vivid colors, mask, focus mode, metric or budgets changed since this result was computed – recompute to apply.'

const percent = (share: number) => `${(share * 100).toFixed(1)}%`

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

const sameCounts = (first: number[], second: number[]) => first.length === second.length && first.every((value, index) => value === second[index])

interface LengthDraft {
  sequencesHash: string
  meters: number
}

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
  const [lengthDraft, setLengthDraft] = useState<LengthDraft | null>(null)
  const [extraMeters, setExtraMeters] = useState(defaultExtraMeters)
  const [targetDraft, setTargetDraft] = useState<string | null>(null)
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
  const fullSequences = result?.fullSequences
  const lineOrder = result?.lineOrder
  const fullSolve = useMemo(
    (): FullSolve | undefined => (fullSequences === undefined || lineOrder === undefined ? undefined : { sequences: fullSequences, lineOrder }),
    [fullSequences, lineOrder],
  )
  const solveFrame = resultFrame(project)
  const fullMeters = useMemo(
    () => (fullSolve === undefined ? 0 : (result?.fullMeters ?? truncateResult(fullSolve, Infinity, solveFrame).totalMeters)),
    [fullSolve, result?.fullMeters, solveFrame],
  )
  const draftMeters = lengthDraft !== null && lengthDraft.sequencesHash === result?.sequencesHash ? lengthDraft.meters : null
  const draft = useMemo(() => {
    if (draftMeters === null || fullSolve === undefined || result === undefined) return null
    const truncated = truncateResult(fullSolve, draftMeters, solveFrame)
    if (sameCounts(truncated.linesPerLayer, result.linesPerLayer)) return null
    const canMeasureCoverage = weights.length === solveFrame.simResolution * solveFrame.simResolution
    return { ...truncated, meanCoverage: canMeasureCoverage ? meanCoverageOf(truncated.sequences, solveFrame, weights) : null }
  }, [draftMeters, fullSolve, result, solveFrame, weights])
  const activeIsFull = fullSolve !== undefined && result !== undefined && sum(result.linesPerLayer) === fullSolve.lineOrder.length

  useEffect(() => {
    if (!result || !resultIsCurrent || isRunning) return
    const inputs = { threads: project.threads, background: project.background, frame: project.frame }
    if (draft === null) {
      drawPreview(resultCanvasRef.current, result.sequences, inputs, resultPreviewResolution)
      return
    }
    const timer = window.setTimeout(
      () => drawPreview(resultCanvasRef.current, draft.sequences, inputs, lengthPreviewResolution),
      lengthPreviewDelayMs,
    )
    return () => window.clearTimeout(timer)
  }, [result, resultIsCurrent, isRunning, draft, project.threads, project.background, project.frame])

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

  const runSolve = async (runProject: Project, confirmText: string, resumeFrom?: ResumeLines) => {
    const resultHasSpinProgress = result !== undefined && hasSpinProgress(project.progressBySequencesHash[result.sequencesHash])
    if (resultHasSpinProgress && !window.confirm(confirmText)) return
    setIsRunning(true)
    setErrorMessage(null)
    setStopReason(null)
    setProgress(null)
    try {
      const run = startSolve(solveRequestFor(runProject, target, weights, resumeFrom), (next) => {
        setProgress(next)
        scheduleLiveDraw(next)
      })
      cancelRef.current = run.cancel
      const solved = await run.result
      setStopReason(solved.stoppedBecause)
      onProjectChange(withNewResult({ ...projectRef.current, totalBudgetMeters: runProject.totalBudgetMeters }, solved, runProject))
    } catch (error) {
      if (error instanceof SolveCancelledError) setStopReason('cancelled')
      else setErrorMessage(error instanceof Error ? error.message : 'The computation failed.')
    } finally {
      cancelRef.current = null
      setIsRunning(false)
    }
  }

  const handleStart = () => runSolve(project, recomputeConfirmText)

  const handleAddThread = () => {
    const resumeFrom = result === undefined ? undefined : activeLines(result)
    if (resumeFrom === undefined) return
    setLengthDraft(null)
    void runSolve({ ...project, totalBudgetMeters: extendedTarget(project, extraMeters) }, extendConfirmText, resumeFrom)
  }

  const confirmLengthChange = () => {
    const resultHasSpinProgress = result !== undefined && hasSpinProgress(project.progressBySequencesHash[result.sequencesHash])
    return !resultHasSpinProgress || window.confirm(lengthConfirmText)
  }

  const handleApplyLength = (meters: number) => {
    if (!confirmLengthChange()) return
    setLengthDraft(null)
    onProjectChange(withThreadLength(project, meters, weights))
  }

  const handleResetLength = () => {
    if (activeIsFull) setLengthDraft(null)
    else handleApplyLength(Infinity)
  }

  const engine = projectEngine(project)
  const isClassic = engine === 'classic'
  const shown = draft ?? result
  const totalLines = shown ? sum(shown.linesPerLayer) : 0
  const totalMeters = shown ? sum(shown.metersPerLayer) : 0
  const shownCoverage = draft === null ? result?.meanCoverage : draft.meanCoverage
  const sliderMax = Math.ceil(fullMeters / lengthSliderStep) * lengthSliderStep
  const sliderValue = draftMeters ?? Math.round(sum(result?.metersPerLayer ?? []) / lengthSliderStep) * lengthSliderStep

  const isLivePreviewShown = isRunning || (stopReason === 'cancelled' && progress !== null)
  const isResultShown = result !== undefined && !isRunning && resultIsCurrent
  const hasPreview = isLivePreviewShown || isResultShown

  return (
    <section className={hasPreview ? 'split-layout' : 'step-panel'}>
      <div className="split-side card">
        {isResultShown && fullSolve !== undefined && (
          <div className="length-control">
            <div className="adjust-slider">
              <div className="adjust-slider-header">
                <label htmlFor="thread-length" className="adjust-slider-label">
                  Thread length
                </label>
                <output htmlFor="thread-length" className="adjust-slider-value">
                  {Math.round(totalMeters)} m
                </output>
              </div>
              <input
                id="thread-length"
                type="range"
                min={0}
                max={sliderMax}
                step={lengthSliderStep}
                value={sliderValue}
                onChange={(event) => setLengthDraft({ sequencesHash: result.sequencesHash, meters: Number(event.target.value) })}
              />
              <p className="hint-text">Shorten the thread without recomputing. {Math.round(fullMeters)} m were computed.</p>
            </div>
            {draft !== null && (
              <p role="status" className="banner banner-warning">
                Preview – apply to use this length for stringing.
              </p>
            )}
            <div className="button-row">
              <button
                type="button"
                className="button-primary"
                disabled={draft === null || draft.lineCount === 0}
                onClick={() => draftMeters !== null && handleApplyLength(draftMeters)}
              >
                Apply
              </button>
              <button type="button" disabled={activeIsFull && draft === null} onClick={handleResetLength}>
                Reset to full length
              </button>
            </div>
          </div>
        )}
        {isResultShown && fullSolve !== undefined && (
          <div className="stack">
            <div className="button-row">
              <select aria-label="Extra thread" value={extraMeters} onChange={(event) => setExtraMeters(Number(event.target.value))}>
                {extraThreadOptions.map((option) => (
                  <option key={option.meters} value={option.meters}>
                    {option.label}
                  </option>
                ))}
              </select>
              <button type="button" disabled={isRunning || secondaryInputChanged} onClick={handleAddThread}>
                Add thread
              </button>
            </div>
            <p className="hint-text">{secondaryInputChanged ? extendBlockedHint : extendHint}</p>
          </div>
        )}
        {isResultShown && fullSolve === undefined && <p className="hint-text">{legacyLengthText}</p>}
        <p className="stat-line">{modeTexts[engine]}</p>
        <div className="button-row">
          <button
            type="button"
            className={result ? undefined : 'button-primary'}
            onClick={handleStart}
            disabled={isRunning || project.threads.length === 0}
          >
            {result ? 'Recompute' : 'Start computation'}
          </button>
          <button type="button" onClick={() => cancelRef.current?.()} disabled={!isRunning}>
            Cancel
          </button>
        </div>
        {!result && !isRunning && <p className="hint-text">{beforeComputeText}</p>}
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
            Colors, background, mode or rim changed – please recompute.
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
        <details className="advanced-section">
          <summary>Advanced</summary>
          <div className="stack">
            <label>
              <span>Thread target (m)</span>
              <input
                type="number"
                min={1}
                step="any"
                value={targetDraft ?? String(project.totalBudgetMeters)}
                disabled={isRunning}
                onChange={(event) => {
                  setTargetDraft(event.target.value)
                  handleTotalBudgetChange(event.target.value)
                }}
                onBlur={() => setTargetDraft(null)}
              />
            </label>
            <p className="hint-text">{targetHints[engine]}</p>
            {!isClassic && (
              <>
                {project.threads.map((thread, index) => (
                  <label key={thread.id}>
                    <span>Maximum {thread.name} (m, optional)</span>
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
                  <span>Color matching</span>
                  <select
                    value={project.metric}
                    disabled={isRunning}
                    onChange={(event) => handleMetricChange(event.target.value as ErrorMetric)}
                  >
                    <option value="oklab">Perceptual (recommended)</option>
                    <option value="linearRgb">Physical light mixing</option>
                  </select>
                </label>
                <p className="hint-text">{metricTexts.oklab}</p>
                <p className="hint-text">{metricTexts.linearRgb}</p>
              </>
            )}
          </div>
        </details>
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
          {isResultShown && shown && (
            <div className="stack">
              <div className="canvas-frame">
                <canvas ref={resultCanvasRef} className="preview-canvas" aria-label="Result preview" />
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
                        <td className="numeric">{shown.linesPerLayer[index]}</td>
                        <td className="numeric">{shown.metersPerLayer[index].toFixed(1)}</td>
                        <td className="numeric">{percent(shown.metersPerLayer[index] / metersPerCone)}</td>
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
              <p className="stat-line">
                Mean coverage: {shownCoverage === null || shownCoverage === undefined ? '–' : `${(shownCoverage * 100).toFixed(1)}%`}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
