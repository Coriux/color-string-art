import { useCallback, useEffect, useRef, useState } from 'react'
import { circleWeights } from '../domain/imageInput.ts'
import type { CropSquare } from '../domain/imageInput.ts'
import { isResultCurrent, parseProject } from '../domain/project.ts'
import type { Project } from '../domain/project.ts'
import type { Thread } from '../engine/types.ts'
import { storage } from '../platform/storage.ts'
import type { ProjectSummary } from '../platform/storage.ts'
import { ComputeStep } from './ComputeStep.tsx'
import { ImageStep } from './ImageStep.tsx'
import type { ImageReadyPayload } from './ImageStep.tsx'
import { MaskBrush } from './MaskBrush.tsx'
import { PaletteStep } from './PaletteStep.tsx'
import { RimSetup } from './RimSetup.tsx'
import { SpinPanel } from './SpinPanel.tsx'
import { StartScreen } from './StartScreen.tsx'
import { computeTarget, createProject, defaultFrame, downloadProject, fileNameWithoutExtension, loadProjectData } from './projectFile.ts'
import type { LoadedProjectData } from './projectFile.ts'
import { encodeWeightsPng } from './weightsPng.ts'
import './App.css'

type StepId = 'image' | 'brush' | 'palette' | 'rim' | 'compute' | 'spin'

const saveErrorText = 'Speichern fehlgeschlagen – bitte Sicherung exportieren.'
const copySuffix = ' (Kopie)'
const existingProjectText = (name: string): string =>
  `Ein Projekt mit dieser ID existiert bereits (${name}). OK = überschreiben, Abbrechen = als Kopie importieren.`
const solvingHint = 'Berechnung läuft – erst abbrechen'

const steps: { id: StepId; label: string }[] = [
  { id: 'image', label: 'Bild' },
  { id: 'brush', label: 'Pinsel' },
  { id: 'palette', label: 'Farben' },
  { id: 'rim', label: 'Felge' },
  { id: 'compute', label: 'Berechnen' },
  { id: 'spin', label: 'Spannen' },
]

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
  openRef.current = open

  const refreshProjects = useCallback(async () => {
    try {
      setProjects(await storage.listProjects())
    } catch {
      setSaveError(true)
    }
  }, [])

  const saveProject = useCallback(async (project: Project) => {
    try {
      await storage.saveProject(project)
      setSaveError(false)
    } catch {
      setSaveError(true)
    }
  }, [])

  useEffect(() => {
    if (step !== 'spin') return
    Promise.resolve(navigator.storage?.persist?.()).catch(() => {})
  }, [step])

  useEffect(() => {
    refreshProjects()
  }, [refreshProjects])

  const commitProject = useCallback((changes: Partial<Project>, persist: boolean) => {
    const base = openRef.current?.project
    if (!base) return
    const project = { ...base, ...changes }
    openRef.current = { ...openRef.current!, project }
    setOpen((current) => (current ? { ...current, project } : current))
    if (persist) void saveProject(project)
  }, [saveProject])

  const handleImageReady = (payload: ImageReadyPayload) => {
    const size = Math.min(payload.width, payload.height)
    const crop = { left: (payload.width - size) / 2, top: (payload.height - size) / 2, size }
    cropRef.current = crop
    const weights = circleWeights(defaultFrame.simResolution)
    const project = createProject(
      fileNameWithoutExtension(payload.fileName),
      payload.sourceImageDataUrl,
      crop,
      encodeWeightsPng(weights, defaultFrame.simResolution),
    )
    const image = { width: payload.width, height: payload.height, rgba: payload.rgba }
    setOpen({
      project,
      data: { image, weights, target: computeTarget(image, crop, project.frame.simResolution) },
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
      setOpen({ project, data })
    }
    void saveProject(project)
    setStep(next)
  }

  const handleWeightsChange = (weights: Float32Array) => {
    const current = openRef.current
    if (!current?.data) return
    const project = { ...current.project, weightsPng: encodeWeightsPng(weights, current.project.frame.simResolution) }
    setOpen({ project, data: { ...current.data, weights } })
  }

  const handleThreadsChange = (threads: Thread[]) => {
    if (!open) return
    const { project } = open
    const layerBudgetMeters = threads.map((thread) => {
      const previousIndex = project.threads.findIndex((entry) => entry.id === thread.id)
      return previousIndex < 0 ? undefined : project.layerBudgetMeters[previousIndex]
    })
    commitProject({ threads, layerBudgetMeters }, false)
  }

  const handleOpenProject = async (id: string) => {
    setMessage(null)
    try {
      const project = await storage.loadProject(id)
      if (!project) throw new Error('Das Projekt wurde nicht gefunden.')
      const data = await loadProjectData(project)
      cropRef.current = project.crop
      setOpen({ project, data })
      setStep('brush')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Das Projekt konnte nicht geöffnet werden.')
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
      setMessage(error instanceof Error ? error.message : 'Der Import ist fehlgeschlagen.')
    }
  }

  const handleBackToList = async () => {
    if (open) await saveProject(open.project)
    setOpen(null)
    setIsCreating(false)
    await refreshProjects()
  }

  if (!open && !isCreating) {
    return (
      <main className="app">
        <h1>Farbige String Art</h1>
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

  return (
    <main className="app">
      <header className="app-header">
        <h1>Farbige String Art</h1>
        {project && (
          <input
            type="text"
            aria-label="Projektname"
            value={project.name}
            onChange={(event) => commitProject({ name: event.target.value }, false)}
          />
        )}
        <button type="button" disabled={isSolving} title={isSolving ? solvingHint : undefined} onClick={handleBackToList}>
          Projektliste
        </button>
        {project && (
          <button type="button" onClick={() => downloadProject(project)}>
            Export (JSON)
          </button>
        )}
      </header>
      <nav className="step-bar">
        {steps.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-current={step === entry.id ? 'step' : undefined}
            disabled={isSolving || !isStepEnabled(entry.id)}
            title={isSolving ? solvingHint : undefined}
            onClick={() => goToStep(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </nav>
      {saveError && (
        <p role="alert" className={step === 'spin' ? 'save-error save-error-prominent' : 'save-error'}>
          {saveErrorText}
        </p>
      )}
      <div hidden={step !== 'image'}>
        <ImageStep onImageReady={handleImageReady} onCropChange={handleCropChange} />
        {hasImage && <p>Ein neues Foto erzeugt ein neues Projekt.</p>}
      </div>
      {hasImage && step === 'brush' && (
        <MaskBrush
          target={data.target}
          resolution={project.frame.simResolution}
          initialWeights={data.weights}
          onWeightsChange={handleWeightsChange}
        />
      )}
      {hasImage && step === 'palette' && (
        <PaletteStep
          target={data.target}
          weights={data.weights}
          resolution={project.frame.simResolution}
          background={project.background}
          threads={project.threads}
          onBackgroundChange={(background) => commitProject({ background }, false)}
          onThreadsChange={handleThreadsChange}
        />
      )}
      {hasImage && step === 'rim' && (
        <RimSetup
          frame={project.frame}
          numbering={project.numbering}
          onChange={(change) => commitProject(change, false)}
        />
      )}
      {hasImage && step === 'compute' && (
        <ComputeStep
          project={project}
          target={data.target}
          weights={data.weights}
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
