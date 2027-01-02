import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { circleWeights } from '../domain/imageInput.ts'
import type { CropSquare } from '../domain/imageInput.ts'
import { isResultCurrent, parseProject, projectAdjustments, projectEngine, projectFocusMode, projectVividColors, withEngine, withVividColors } from '../domain/project.ts'
import type { Project } from '../domain/project.ts'
import { solverTarget, solverWeights } from '../domain/solverInput.ts'
import type { SolverEngine, Thread } from '../engine/types.ts'
import { storage } from '../platform/storage.ts'
import type { ProjectSummary } from '../platform/storage.ts'
import { AdjustStep } from './AdjustStep.tsx'
import { ComputeStep } from './ComputeStep.tsx'
import { ImageStep } from './ImageStep.tsx'
import type { ImageReadyPayload } from './ImageStep.tsx'
import { MaskBrush } from './MaskBrush.tsx'
import { PaletteStep } from './PaletteStep.tsx'
import { PortraitNotice } from './PortraitNotice.tsx'
import { RimSetup } from './RimSetup.tsx'
import { SpinPanel } from './SpinPanel.tsx'
import { StartScreen } from './StartScreen.tsx'
import { adoptSubjectMark, mergePainted } from '../domain/subjectImportance.ts'
import { computeTarget, createProject, defaultFrame, downloadProject, encodePaintedPng, fileNameWithoutExtension, loadProjectData } from './projectFile.ts'
import type { LoadedProjectData } from './projectFile.ts'
import { encodeWeightsPng } from './weightsPng.ts'
import { encodeMaskPng } from './maskPng.ts'
import { usePortraitPrep } from './usePortraitPrep.ts'
import type { PortraitPrepSettings } from '../domain/portraitPrep.ts'
import type { GrayImage } from '../domain/subjectMask.ts'
import './App.css'

type StepId = 'image' | 'adjust' | 'brush' | 'palette' | 'rim' | 'compute' | 'spin'

const saveErrorText = 'Saving failed – please export a backup.'
const copySuffix = ' (copy)'
const existingProjectText = (name: string): string =>
  `A project with this ID already exists (${name}). OK = overwrite, Cancel = import as copy.`
const solvingHint = 'Computation running – cancel it first'
const preparingText = 'Preparing portrait…'

const steps: { id: StepId; label: string }[] = [
  { id: 'image', label: 'Image' },
  { id: 'adjust', label: 'Adjust' },
  { id: 'brush', label: 'Brush' },
  { id: 'palette', label: 'Colors' },
  { id: 'rim', label: 'Rim' },
  { id: 'compute', label: 'Compute' },
  { id: 'spin', label: 'String' },
]

const stepsUsingAdjustedTarget: StepId[] = ['brush', 'palette', 'compute']
const stepsUsingSolverWeights: StepId[] = ['palette', 'compute']

interface OpenProject {
  project: Project
  data: LoadedProjectData | null
}

export default function App() {
  const [open, setOpen] = useState<OpenProject | null>(null)
  const [step, setStep] = useState<StepId>('image')
  const [isCreating, setIsCreating] = useState(false)
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [isSolving, setIsSolving] = useState(false)
  const cropRef = useRef<CropSquare | null>(null)
  const openRef = useRef<OpenProject | null>(null)

  const replaceOpen = useCallback((next: OpenProject | null) => {
    openRef.current = next
    setOpen(next)
  }, [])

  const refreshProjects = useCallback(async () => {
    try {
      setProjects(await storage.listProjects())
    } catch {
      setSaveError(true)
    }
  }, [])

  const saveProject = useCallback(async (project: Project): Promise<boolean> => {
    try {
      await storage.saveProject(project)
      setSaveError(false)
      return true
    } catch {
      setSaveError(true)
      return false
    }
  }, [])

  useEffect(() => {
    if (step !== 'spin') return
    Promise.resolve(navigator.storage?.persist?.()).catch(() => {})
  }, [step])

  useEffect(() => {
    let isCancelled = false
    storage
      .listProjects()
      .then((summaries) => {
        if (!isCancelled) setProjects(summaries)
      })
      .catch(() => {
        if (!isCancelled) setSaveError(true)
      })
    return () => {
      isCancelled = true
    }
  }, [])

  const commitProject = useCallback((changes: Partial<Project>, persist: boolean) => {
    const base = openRef.current?.project
    if (!base) return
    const project = { ...base, ...changes }
    replaceOpen({ ...openRef.current!, project })
    if (persist) void saveProject(project)
  }, [replaceOpen, saveProject])

  const handleImageReady = (payload: ImageReadyPayload) => {
    const crop = payload.crop
    cropRef.current = crop
    const weights = circleWeights(defaultFrame.simResolution)
    const subjectMask = payload.subjectMask
    const project = createProject(
      fileNameWithoutExtension(payload.fileName),
      payload.sourceImageDataUrl,
      crop,
      encodeWeightsPng(weights, defaultFrame.simResolution),
      subjectMask ? encodeMaskPng(subjectMask) : undefined,
    )
    const image = { width: payload.width, height: payload.height, rgba: payload.rgba }
    replaceOpen({
      project,
      data: { image, weights, target: computeTarget(image, crop, project.frame.simResolution), ...(subjectMask ? { subjectMask } : {}) },
    })
    void saveProject(project).then(refreshProjects)
  }

  const handleCropChange = useCallback((crop: CropSquare) => {
    cropRef.current = crop
  }, [])

  const goToStep = (next: StepId) => {
    const current = openRef.current
    if (!current) return
    let { project, data } = current
    if (step === 'image' && next !== 'image' && data && cropRef.current) {
      const crop = cropRef.current
      project = { ...project, crop }
      data = { ...data, target: computeTarget(data.image, crop, project.frame.simResolution) }
      replaceOpen({ project, data })
    }
    void saveProject(project)
    setStep(next)
  }

  const updateWeights = useCallback(
    (weights: Float32Array, painted: Uint8Array, changes: Partial<Project> = {}) => {
      const current = openRef.current
      if (!current?.data) return
      const resolution = current.project.frame.simResolution
      const project = { ...current.project, ...changes, weightsPng: encodeWeightsPng(weights, resolution), paintedMaskPng: encodePaintedPng(painted, resolution) }
      replaceOpen({ project, data: { ...current.data, weights, painted } })
    },
    [replaceOpen],
  )

  const handleBrushChange = useCallback(
    (weights: Float32Array, stroke: Uint8Array | null) => updateWeights(weights, mergePainted(openRef.current?.data?.painted, stroke, weights.length)),
    [updateWeights],
  )

  const handleSubjectMarkChange = useCallback(
    (weights: Float32Array, subjectMarkKey: string) =>
      updateWeights(weights, mergePainted(openRef.current?.data?.painted, new Uint8Array(weights.length), weights.length), { subjectMarkKey }),
    [updateWeights],
  )

  const handlePortraitPrepChange = useCallback((portraitPrep: PortraitPrepSettings) => commitProject({ portraitPrep }, false), [commitProject])

  const handleSubjectMaskChange = useCallback(
    (subjectMask: GrayImage, subjectMaskPng: string) => {
      const current = openRef.current
      if (!current?.data) return
      const project = { ...current.project, subjectMaskPng }
      replaceOpen({ project, data: { ...current.data, subjectMask } })
      void saveProject(project)
    },
    [replaceOpen, saveProject],
  )

  const portrait = usePortraitPrep({
    project: open?.project,
    data: open?.data,
    onSettingsChange: handlePortraitPrepChange,
    onMaskChange: handleSubjectMaskChange,
    onSubjectMarkChange: handleSubjectMarkChange,
  })

  const handleThreadsChange = (threads: Thread[]) => {
    if (!open) return
    const { project } = open
    const layerBudgetMeters = threads.map((thread) => {
      const previousIndex = project.threads.findIndex((entry) => entry.id === thread.id)
      return previousIndex < 0 ? undefined : project.layerBudgetMeters[previousIndex]
    })
    commitProject({ threads, layerBudgetMeters }, false)
  }

  const handleEngineChange = (engine: SolverEngine) => {
    const current = openRef.current
    if (!current) return
    replaceOpen({ ...current, project: withEngine(current.project, engine) })
  }

  const handleVividColorsChange = (vividColors: boolean) => {
    const current = openRef.current
    if (!current) return
    replaceOpen({ ...current, project: withVividColors(current.project, vividColors) })
  }

  const handleOpenProject = async (id: string) => {
    setMessage(null)
    try {
      const project = await storage.loadProject(id)
      if (!project) throw new Error('The project was not found.')
      const data = await loadProjectData(project)
      cropRef.current = project.crop
      replaceOpen({ project: adoptSubjectMark(project), data })
      setStep('brush')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The project could not be opened.')
    }
  }

  const handleImport = async (file: File) => {
    setMessage(null)
    try {
      const parsed = parseProject(await file.text())
      const existing = await storage.loadProject(parsed.id)
      const keepsExisting = existing !== undefined && !window.confirm(existingProjectText(existing.name))
      const project = keepsExisting ? { ...parsed, id: crypto.randomUUID(), name: `${parsed.name}${copySuffix}` } : parsed
      await storage.saveProject(project)
      await refreshProjects()
      await handleOpenProject(project.id)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The import failed.')
    }
  }

  const handleBackToList = async () => {
    if (open && !(await saveProject(open.project))) return
    replaceOpen(null)
    setIsCreating(false)
    await refreshProjects()
  }

  const croppedTarget = portrait.isActive ? portrait.preparedTarget : open?.data?.target
  const paintedWeights = open?.data?.weights
  const adjustments = open ? projectAdjustments(open.project) : undefined
  const focusMode = open ? projectFocusMode(open.project) : false
  const needsAdjustedTarget = stepsUsingAdjustedTarget.includes(step)
  const needsSolverWeights = stepsUsingSolverWeights.includes(step)
  const adjustedTarget = useMemo(
    () => (croppedTarget && adjustments && needsAdjustedTarget ? solverTarget(croppedTarget, { adjustments }) : undefined),
    [croppedTarget, adjustments, needsAdjustedTarget],
  )
  const openProjectId = open?.project.id
  const [lastShown, setLastShown] = useState<{ projectId: string | undefined; target: Float32Array } | null>(null)
  if (adjustedTarget && adjustedTarget !== lastShown?.target) setLastShown({ projectId: openProjectId, target: adjustedTarget })
  const previousTarget = lastShown?.projectId === openProjectId ? lastShown?.target : undefined
  const brushTarget = adjustedTarget ?? previousTarget
  const computeStepTarget = adjustedTarget ?? (isSolving ? previousTarget : undefined)
  const focusedWeights = useMemo(
    () => (paintedWeights && needsSolverWeights ? solverWeights(paintedWeights, { focusMode }) : undefined),
    [paintedWeights, focusMode, needsSolverWeights],
  )

  if (!open && !isCreating) {
    return (
      <main className="app">
        <header className="app-header">
          <h1 className="app-brand">Colored String Art</h1>
        </header>
        <StartScreen
          projects={projects}
          errorMessage={message}
          onOpen={handleOpenProject}
          onImport={handleImport}
          onCreate={() => {
            setStep('image')
            setIsCreating(true)
          }}
        />
      </main>
    )
  }

  const project = open?.project
  const data = open?.data
  const hasImage = project !== undefined && data !== null && data !== undefined
  const isStepEnabled = (id: StepId): boolean => {
    if (id === 'image') return true
    if (!hasImage) return false
    if (id === 'compute') return project.threads.length > 0
    if (id === 'spin') return isResultCurrent(project) || Object.keys(project.archivedResults).length > 0
    return true
  }

  const currentStepIndex = steps.findIndex((entry) => entry.id === step)

  return (
    <main className="app">
      <header className="app-header">
        <h1 className="app-brand">Colored String Art</h1>
        {project && (
          <input
            type="text"
            className="project-name-input"
            aria-label="Project name"
            value={project.name}
            onChange={(event) => commitProject({ name: event.target.value }, false)}
          />
        )}
        <span className="app-header-spacer" />
        <button type="button" className="button-ghost" disabled={isSolving} title={isSolving ? solvingHint : undefined} onClick={handleBackToList}>
          Project list
        </button>
        {project && (
          <button type="button" className="button-ghost" onClick={() => downloadProject(project)}>
            Export (JSON)
          </button>
        )}
      </header>
      <nav className="stepper">
        {steps.map((entry, entryIndex) => (
          <button
            key={entry.id}
            type="button"
            className={entryIndex < currentStepIndex && isStepEnabled(entry.id) ? 'step-done' : undefined}
            aria-current={step === entry.id ? 'step' : undefined}
            disabled={isSolving || !isStepEnabled(entry.id)}
            title={isSolving ? solvingHint : undefined}
            onClick={() => goToStep(entry.id)}
          >
            <span className="step-number" aria-hidden="true">
              {entryIndex + 1}
            </span>
            {entry.label}
          </button>
        ))}
      </nav>
      {saveError && (
        <p role="alert" className={step === 'spin' ? 'banner save-error save-error-prominent' : 'banner save-error'}>
          {saveErrorText}
        </p>
      )}
      <div hidden={step !== 'image'}>
        <ImageStep onImageReady={handleImageReady} onCropChange={handleCropChange} />
        {hasImage && <p className="hint-text">A new photo creates a new project.</p>}
      </div>
      {hasImage && step === 'adjust' && adjustments && (
        <AdjustStep
          target={data.target}
          resolution={project.frame.simResolution}
          adjustments={adjustments}
          onAdjustmentsChange={(next) => commitProject({ adjustments: next }, false)}
          portrait={portrait.panel}
        />
      )}
      {hasImage && portrait.isPreparing && needsAdjustedTarget && (
        <p role="status" className="banner">
          {preparingText}
        </p>
      )}
      {hasImage && portrait.notice && needsAdjustedTarget && <PortraitNotice notice={portrait.notice} />}
      {hasImage && step === 'brush' && brushTarget && (
        <MaskBrush
          target={brushTarget}
          resolution={project.frame.simResolution}
          initialWeights={data.weights}
          focusMode={focusMode}
          onWeightsChange={handleBrushChange}
          onFocusModeChange={(next) => commitProject({ focusMode: next }, false)}
        />
      )}
      {hasImage && step === 'palette' && adjustedTarget && focusedWeights && (
        <PaletteStep
          target={adjustedTarget}
          weights={focusedWeights}
          resolution={project.frame.simResolution}
          background={project.background}
          threads={project.threads}
          vividColors={projectVividColors(project)}
          saturation={adjustments?.enabled ? adjustments.saturation : 0}
          engine={projectEngine(project)}
          onEngineChange={handleEngineChange}
          onBackgroundChange={(background) => commitProject({ background }, false)}
          onThreadsChange={handleThreadsChange}
          onVividColorsChange={handleVividColorsChange}
        />
      )}
      {hasImage && step === 'rim' && (
        <RimSetup
          frame={project.frame}
          numbering={project.numbering}
          onChange={(change) => commitProject(change, false)}
        />
      )}
      {hasImage && step === 'compute' && computeStepTarget && focusedWeights && (
        <ComputeStep
          project={project}
          target={computeStepTarget}
          weights={focusedWeights}
          onRunningChange={setIsSolving}
          onProjectChange={(next) => {
            commitProject(next, true)
            if (next.result !== project.result) refreshProjects()
          }}
        />
      )}
      {hasImage && step === 'spin' && (
        <SpinPanel
          project={project}
          getLatestProject={() => openRef.current?.project}
          onProjectChange={(changes) => commitProject(changes, true)}
        />
      )}
    </main>
  )
}
