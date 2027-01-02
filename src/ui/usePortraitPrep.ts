import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { withSubjectImportance } from '../domain/imageInput.ts'
import { hashText, isPortraitPrepActive, projectPortraitPrep } from '../domain/project.ts'
import type { Project } from '../domain/project.ts'
import type { PortraitPrepSettings } from '../domain/portraitPrep.ts'
import type { PreparedTarget } from '../domain/preparedTarget.ts'
import { subjectShare } from '../domain/subjectMask.ts'
import type { GrayImage } from '../domain/subjectMask.ts'
import { createPrepClient } from '../worker/prepClient.ts'
import type { PrepClient } from '../worker/prepClient.ts'
import type { PortraitPanel } from './AdjustStep.tsx'
import { encodeMaskPng } from './maskPng.ts'
import type { LoadedProjectData } from './projectFile.ts'
import {
  SubjectDetectionError,
  detectSubject,
  isSubjectModelCached,
  removeSubjectModel,
  requestPersistentStorage,
  segmentationSupport,
} from './subjectDetection.ts'
import type { DetectionState } from './subjectDetection.ts'

interface PortraitPrepOptions {
  project: Project | undefined
  data: LoadedProjectData | null | undefined
  onSettingsChange: (settings: PortraitPrepSettings) => void
  onMaskChange: (mask: GrayImage, maskPng: string, settings: PortraitPrepSettings) => void
  onWeightsChange: (weights: Float32Array) => void
}

export interface PortraitPrepState {
  isActive: boolean
  preparedTarget: Float32Array | undefined
  isPreparing: boolean
  panel: PortraitPanel | undefined
}

const prepDelayMs = 120
const idleDetection: DetectionState = { status: 'idle' }
const missingSubjectShare = 0.005

const sameWeights = (first: Float32Array, second: Float32Array): boolean => first.length === second.length && first.every((value, index) => value === second[index])

export function usePortraitPrep({ project, data, onSettingsChange, onMaskChange, onWeightsChange }: PortraitPrepOptions): PortraitPrepState {
  const [detectionEntry, setDetectionEntry] = useState<{ projectId: string | undefined; state: DetectionState }>({ projectId: undefined, state: idleDetection })
  const [modelCached, setModelCached] = useState(false)
  const [prepared, setPrepared] = useState<({ key: string } & PreparedTarget) | null>(null)
  const clientRef = useRef<PrepClient | null>(null)
  const cancelDetectionRef = useRef<(() => void) | null>(null)
  const weightsRef = useRef<Float32Array | undefined>(undefined)
  const markedRef = useRef<{ key: string; coverage: Float32Array } | null>(null)
  const support = useMemo(() => segmentationSupport(), [])

  const projectId = project?.id
  const detection = detectionEntry.projectId === projectId ? detectionEntry.state : idleDetection
  const setDetection = useCallback((state: DetectionState) => setDetectionEntry({ projectId, state }), [projectId])
  const settings = project ? projectPortraitPrep(project) : undefined
  const subjectMask = data?.subjectMask
  const isActive = project !== undefined && subjectMask !== undefined && isPortraitPrepActive(project)
  const resolution = project?.frame.simResolution ?? 0
  const sourceKey = project ? `${project.id}:${hashText(project.subjectMaskPng ?? '')}` : ''
  const prepKey = useMemo(() => {
    if (!isActive || !project || !settings) return ''
    const { markSubjectImportant: _markSubjectImportant, ...look } = settings
    return JSON.stringify([sourceKey, project.crop, resolution, look])
  }, [isActive, project, settings, sourceKey, resolution])
  const current = prepared !== null && prepared.key === prepKey ? prepared : null

  useEffect(() => {
    weightsRef.current = data?.weights
  }, [data?.weights])


  useEffect(() => {
    markedRef.current = null
    return () => cancelDetectionRef.current?.()
  }, [projectId])

  useEffect(() => {
    let isCurrent = true
    isSubjectModelCached()
      .then((cached) => {
        if (isCurrent) setModelCached(cached)
      })
      .catch(() => {})
    return () => {
      isCurrent = false
    }
  }, [])

  useEffect(
    () => () => {
      clientRef.current?.dispose()
      cancelDetectionRef.current?.()
    },
    [],
  )

  useEffect(() => {
    if (!isActive || !project || !data || !subjectMask || !settings || prepKey === '') return
    let isCurrent = true
    const timer = window.setTimeout(() => {
      clientRef.current ??= createPrepClient()
      clientRef.current
        .run({ sourceKey, image: data.image, mask: subjectMask, crop: project.crop, resolution, settings })
        .then((result) => {
          if (isCurrent && result) setPrepared({ key: prepKey, ...result })
        })
        .catch(() => {})
    }, prepDelayMs)
    return () => {
      isCurrent = false
      window.clearTimeout(timer)
    }
  }, [isActive, prepKey, project, data, subjectMask, settings, sourceKey, resolution])

  const markImportant = isActive && settings?.markSubjectImportant === true
  const coverage = current?.coverage
  const cropKey = project ? JSON.stringify(project.crop) : ''
  const coverageKey = `${sourceKey}|${cropKey}|${resolution}`

  useEffect(() => {
    const weights = weightsRef.current
    if (!weights) return
    if (markImportant && coverage) {
      if (markedRef.current?.key === coverageKey) return
      markedRef.current = { key: coverageKey, coverage }
      const next = withSubjectImportance(weights, coverage, resolution, true)
      if (!sameWeights(next, weights)) onWeightsChange(next)
      return
    }
    const marked = markedRef.current
    if (!markImportant && marked) {
      markedRef.current = null
      const next = withSubjectImportance(weights, marked.coverage, resolution, false)
      if (!sameWeights(next, weights)) onWeightsChange(next)
    }
  }, [markImportant, coverage, coverageKey, resolution, onWeightsChange])

  const runDetection = useCallback(
    (nextSettings: PortraitPrepSettings) => {
      if (!data) return
      cancelDetectionRef.current?.()
      setDetection({ status: 'running', progress: null })
      void requestPersistentStorage()
      const run = detectSubject(data.image, (progress) => setDetection({ status: 'running', progress }))
      cancelDetectionRef.current = run.cancel
      run.result
        .then((mask) => {
          cancelDetectionRef.current = null
          setDetection({ status: 'idle' })
          setModelCached(true)
          onMaskChange(mask, encodeMaskPng(mask), { ...nextSettings, enabled: true })
        })
        .catch((error: unknown) => {
          cancelDetectionRef.current = null
          const hasMask = subjectMask !== undefined
          const kind = error instanceof SubjectDetectionError ? error.kind : 'failed'
          const message = error instanceof Error ? error.message : String(error)
          setDetection(kind === 'cancelled' ? idleDetection : { status: 'error', kind, message })
          if (!hasMask) onSettingsChange({ ...nextSettings, enabled: false })
          isSubjectModelCached().then(setModelCached).catch(() => {})
        })
    },
    [data, subjectMask, onMaskChange, onSettingsChange, setDetection],
  )

  const panel = useMemo((): PortraitPanel | undefined => {
    if (!project || !data || !settings) return undefined
    const hasMask = subjectMask !== undefined
    return {
      card: {
        settings,
        hasMask,
        subjectMissing: hasMask && subjectShare(subjectMask) < missingSubjectShare,
        support,
        modelCached,
        detection,
        isPreparing: isActive && current === null,
        onEnable() {
          const enabledSettings = { ...settings, enabled: true }
          onSettingsChange(enabledSettings)
          if (!hasMask) runDetection(enabledSettings)
        },
        onSettingsChange,
        onDetectAgain: () => runDetection(settings),
        onCancelDetection: () => cancelDetectionRef.current?.(),
        onRemoveModel() {
          removeSubjectModel()
            .then(() => setModelCached(false))
            .catch(() => {})
        },
      },
      preparedTarget: current?.target,
      correction: hasMask
        ? {
            mask: subjectMask,
            sourceWidth: data.image.width,
            sourceHeight: data.image.height,
            crop: project.crop,
            onMaskChange: (mask) => onMaskChange(mask, encodeMaskPng(mask), settings),
          }
        : undefined,
    }
  }, [project, data, settings, subjectMask, support, modelCached, detection, isActive, current, onSettingsChange, onMaskChange, runDetection])

  return { isActive, preparedTarget: current?.target, isPreparing: isActive && current === null, panel }
}
