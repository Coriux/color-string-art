import { useState } from 'react'
import { portraitPresetIds, portraitPrepLimits, smoothingLevels, withPreset } from '../domain/portraitPrep.ts'
import type { PortraitPreset, PortraitPrepSettings, SmoothingLevel } from '../domain/portraitPrep.ts'
import { PortraitNotice } from './PortraitNotice.tsx'
import type { PortraitNoticeContent } from './PortraitNotice.tsx'
import { subjectModelSizeLabel } from './subjectDetection.ts'
import type { DetectionErrorKind, DetectionProgress, DetectionState, SupportVerdict } from './subjectDetection.ts'

export type CorrectionTool = 'add' | 'remove'

export interface PortraitPrepCardProps {
  settings: PortraitPrepSettings
  hasMask: boolean
  subjectMissing: boolean
  support: SupportVerdict
  modelCached: boolean
  detection: DetectionState
  isPreparing: boolean
  notice?: PortraitNoticeContent
  correcting: boolean
  correctionTool: CorrectionTool
  brushRadius: number
  maximumBrushRadius: number
  onEnable: () => void
  onSettingsChange: (settings: PortraitPrepSettings) => void
  onDetectAgain: () => void
  onCancelDetection: () => void
  onRemoveModel: () => void
  onCorrectingChange: (correcting: boolean) => void
  onCorrectionToolChange: (tool: CorrectionTool) => void
  onBrushRadiusChange: (radius: number) => void
}

const presetLabels: Record<PortraitPreset, string> = { portrait: 'Portrait', animal: 'Animal', painting: 'Painting' }
const smoothingLabels: Record<SmoothingLevel, string> = { off: 'Off', light: 'Light', strong: 'Strong' }
const introText = 'Gray background, soft dark outline and crisper details around your subject – the look that works best for portraits and animals.'
const downloadQuestion = `Download subject detection (${subjectModelSizeLabel}, once)?\n\nIt is stored in this browser for next time. Your photo never leaves this device.`
const transparentFallback = 'A PNG with a transparent background works instead.'
const unsupportedTexts: Record<'mobile' | 'memory' | 'browser', string> = {
  mobile: `Automatic subject detection needs a desktop computer. ${transparentFallback}`,
  memory: `This device has too little memory for automatic subject detection. ${transparentFallback}`,
  browser: `This browser cannot run the subject detection. ${transparentFallback}`,
}
const errorTexts: Record<Exclude<DetectionErrorKind, 'cancelled'>, string> = {
  memory: `Not enough memory for the subject detection on this device. Close other tabs and try again. ${transparentFallback}`,
  network: 'The subject detection could not be downloaded. Check your connection and try again.',
  unsupported: `This browser cannot run the subject detection. ${transparentFallback}`,
  failed: `The subject detection failed. Try again. ${transparentFallback}`,
}

const progressText = (progress: DetectionProgress | null): string => {
  if (progress === null || progress.phase === 'loading') return 'Starting subject detection…'
  if (progress.phase === 'detecting') return 'Finding subject…'
  return `Downloading subject detection… ${Math.floor((progress.loaded / progress.total) * 100)}\u00a0%`
}

interface PrepSliderProps {
  id: string
  label: string
  value: number
  unit: string
  limits: { min: number; max: number }
  onChange: (value: number) => void
}

function PrepSlider({ id, label, value, unit, limits, onChange }: PrepSliderProps) {
  return (
    <div className="adjust-slider">
      <div className="adjust-slider-header">
        <label htmlFor={id} className="adjust-slider-label">
          {label}
        </label>
        <output htmlFor={id} className="adjust-slider-value">
          {unit === '' ? value : `${value} ${unit}`}
        </output>
      </div>
      <input id={id} type="range" min={limits.min} max={limits.max} step={1} value={value} onChange={(event) => onChange(Number(event.target.value))} />
    </div>
  )
}

export function PortraitPrepCard(props: PortraitPrepCardProps) {
  const { settings, hasMask, support, modelCached, detection, onSettingsChange } = props
  const [showCredits, setShowCredits] = useState(false)
  const canDetect = support.supported
  const isRunning = detection.status === 'running'
  const canSwitchOn = hasMask || canDetect
  const showControls = settings.enabled && hasMask
  const change = (changes: Partial<PortraitPrepSettings>) => onSettingsChange({ ...settings, ...changes })

  const handleSwitch = (checked: boolean) => {
    if (!checked) {
      change({ enabled: false })
      return
    }
    if (!hasMask && !modelCached && !window.confirm(downloadQuestion)) return
    props.onEnable()
  }

  return (
    <div className="portrait-prep stack">
      <label className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={settings.enabled}
          disabled={!canSwitchOn || isRunning}
          onChange={(event) => handleSwitch(event.target.checked)}
        />
        <span>Portrait prep</span>
      </label>
      {!settings.enabled && <p className="hint-text">{introText}</p>}
      {!support.supported && !hasMask && <p className="hint-text">{unsupportedTexts[support.reason]}</p>}
      {!settings.enabled && hasMask && <p className="hint-text">Subject ready – no download needed.</p>}
      {isRunning && (
        <div className="stack">
          <p role="status" className="banner">
            {progressText(detection.progress)}
          </p>
          {detection.progress?.phase === 'download' && (
            <progress className="portrait-prep-progress" max={detection.progress.total} value={detection.progress.loaded} />
          )}
          <button type="button" className="button-ghost button-small" onClick={props.onCancelDetection}>
            Cancel
          </button>
        </div>
      )}
      {detection.status === 'error' && (
        <p role="alert" className="banner banner-danger">
          {errorTexts[detection.kind]}
        </p>
      )}
      {props.notice && <PortraitNotice notice={props.notice} />}
      {showControls && props.subjectMissing && (
        <p role="status" className="banner banner-warning">
          No subject found – paint it with Correct subject.
        </p>
      )}
      {showControls && props.isPreparing && (
        <p role="status" className="hint-text">
          Preparing portrait…
        </p>
      )}
      {showControls && (
        <>
          <label>
            <span>Preset</span>
            <select value={settings.preset} onChange={(event) => onSettingsChange(withPreset(settings, event.target.value as PortraitPreset))}>
              {portraitPresetIds.map((preset) => (
                <option key={preset} value={preset}>
                  {presetLabels[preset]}
                </option>
              ))}
            </select>
          </label>
          <PrepSlider
            id="prep-background-gray"
            label="Background gray"
            value={settings.backgroundGray}
            unit=""
            limits={portraitPrepLimits.backgroundGray}
            onChange={(backgroundGray) => change({ backgroundGray })}
          />
          <PrepSlider
            id="prep-outline"
            label="Outline"
            value={settings.outlineStrength}
            unit="%"
            limits={portraitPrepLimits.outlineStrength}
            onChange={(outlineStrength) => change({ outlineStrength })}
          />
          <PrepSlider
            id="prep-local-contrast"
            label="Local contrast"
            value={settings.localContrast}
            unit=""
            limits={portraitPrepLimits.localContrast}
            onChange={(localContrast) => change({ localContrast })}
          />
          <div className="stack">
            <span className="adjust-slider-label">Smoothing</span>
            <div className="segmented">
              {smoothingLevels.map((level) => (
                <button key={level} type="button" aria-pressed={settings.smoothing === level} onClick={() => change({ smoothing: level })}>
                  {smoothingLabels[level]}
                </button>
              ))}
            </div>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              role="switch"
              checked={settings.markSubjectImportant}
              onChange={(event) => change({ markSubjectImportant: event.target.checked })}
            />
            <span>Mark subject as important</span>
          </label>
          {props.correcting ? (
            <div className="stack portrait-prep-correction">
              <div className="segmented">
                <button type="button" aria-pressed={props.correctionTool === 'add'} onClick={() => props.onCorrectionToolChange('add')}>
                  Add
                </button>
                <button type="button" aria-pressed={props.correctionTool === 'remove'} onClick={() => props.onCorrectionToolChange('remove')}>
                  Remove
                </button>
              </div>
              <label>
                <span>Brush size</span>
                <input
                  type="range"
                  min={1}
                  max={props.maximumBrushRadius}
                  step={1}
                  value={props.brushRadius}
                  onChange={(event) => props.onBrushRadiusChange(Number(event.target.value))}
                />
              </label>
              <p className="hint-text">Paint on the left image: Add includes areas in the subject, Remove takes them out.</p>
              <button type="button" className="button-ghost" onClick={() => props.onCorrectingChange(false)}>
                Done correcting
              </button>
            </div>
          ) : (
            <button type="button" className="button-ghost" onClick={() => props.onCorrectingChange(true)}>
              Correct subject
            </button>
          )}
          {canDetect && !isRunning && (
            <button type="button" className="button-ghost button-small" onClick={props.onDetectAgain}>
              Detect again
            </button>
          )}
        </>
      )}
      {modelCached && !isRunning && (
        <button type="button" className="button-ghost button-small" onClick={props.onRemoveModel}>
          Remove downloaded model ({subjectModelSizeLabel})
        </button>
      )}
      <button
        type="button"
        className="button-ghost button-small"
        aria-expanded={showCredits}
        onClick={() => setShowCredits((shown) => !shown)}
      >
        About subject detection
      </button>
      {showCredits && (
        <ul className="credits-list">
          <li>Runs entirely in your browser; only the model is downloaded once from Hugging Face.</li>
          <li>
            Model:{' '}
            <a href="https://github.com/ZhengPeng7/BiRefNet" target="_blank" rel="noopener">
              BiRefNet-lite
            </a>{' '}
            (Zheng Peng et al., MIT license) as the ONNX export{' '}
            <a href="https://huggingface.co/studioludens/birefnet-lite-512" target="_blank" rel="noopener">
              studioludens/birefnet-lite-512
            </a>{' '}
            (MIT)
          </li>
          <li>
            Runtime:{' '}
            <a href="https://github.com/microsoft/onnxruntime" target="_blank" rel="noopener">
              onnxruntime-web
            </a>{' '}
            (Microsoft, MIT license)
          </li>
        </ul>
      )}
    </div>
  )
}
