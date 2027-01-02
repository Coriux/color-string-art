import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { hashText, isPortraitPrepActive, projectPortraitPrep } from '../domain/project.ts'
import type { Project } from '../domain/project.ts'
import type { PortraitPrepSettings } from '../domain/portraitPrep.ts'
import type { CachedPrepRequest, PreparedTarget } from '../domain/preparedTarget.ts'
import { subjectImportanceRegion, subjectMarkKeyOf, withSubjectMark } from '../domain/subjectImportance.ts'
import { mergeStrokes, subjectShare, withCorrections } from '../domain/subjectMask.ts'
import type { GrayImage } from '../domain/subjectMask.ts'
import { createPrepClient } from '../worker/prepClient.ts'
import type { PrepClient } from '../worker/prepClient.ts'
import type { PortraitPanel } from './AdjustStep.tsx'
import type { PortraitNoticeContent } from './PortraitNotice.tsx'
import { encodeMaskPng } from './maskPng.ts'
import type { LoadedProjectData } from './projectFile.ts'
import {
  SubjectDetectionError,
  detectSubject,
  downloadQuestion,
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
  onMaskChange: (mask: GrayImage, maskPng: string) => void
  onSubjectMarkChange: (weights: Float32Array, subjectMarkKey: string) => void
}

export interface PortraitPrepState {
  isActive: boolean
  preparedTarget: Float32Array | undefined
  isPreparing: boolean
  notice: PortraitNoticeContent | undefined
  panel: PortraitPanel | undefined
}

interface DetectionRun {
  cancel: () => void
  stroke: GrayImage | null
}

const prepDelayMs = 120
const idleDetection: DetectionState = { status: 'idle' }
const missingSubjectShare = 0.005

export function usePortraitPrep({ project, data, onSettingsChange, onMaskChange, onSubjectMarkChange }: PortraitPrepOptions): PortraitPrepState {
  const [detectionEntry, setDetectionEntry] = useState<{ projectId: string | undefined; state: DetectionState }>({ projectId: undefined, state: idleDetection })
  const [modelCached, setModelCached] = useState(false)
  const [prepared, setPrepared] = useState<({ key: string } & PreparedTarget) | null>(null)
  const [failedPrepKey, setFailedPrepKey] = useState('')
  const clientRef = useRef<PrepClient | null>(null)
  const detectionRunRef = useRef<DetectionRun | null>(null)
  const latestRef = useRef<{ settings: PortraitPrepSettings | undefined; subjectMask: GrayImage | undefined }>({ settings: undefined, subjectMask: undefined })
  const prepInputRef = useRef<Omit<CachedPrepRequest, 'mask'> & { mask: GrayImage | undefined } | null>(null)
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
  const isPrepared = current !== null
  const hasPrepFailed = isActive && !isPrepared && failedPrepKey === prepKey
  const isPreparing = isActive && !isPrepared && !hasPrepFailed

  const abandonDetection = useCallback(() => {
    const run = detectionRunRef.current
    detectionRunRef.current = null
    run?.cancel()
  }, [])

  useEffect(() => {
    latestRef.current = { settings, subjectMask }
    prepInputRef.current =
      project && data && settings ? { sourceKey, image: data.image, mask: subjectMask, crop: project.crop, resolution, settings } : null
  })

  useEffect(
    () => () => {
      abandonDetection()
      setDetectionEntry({ projectId: undefined, state: idleDetection })
    },
    [projectId, abandonDetection],
  )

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

  useEffect(() => () => clientRef.current?.dispose(), [])

  useEffect(() => {
    if (!isPreparing) return
    let isCurrent = true
    const timer = window.setTimeout(() => {
      const input = prepInputRef.current
      if (!input?.mask) return
      clientRef.current ??= createPrepClient()
      clientRef.current
        .run({ ...input, mask: input.mask })
        .then((result) => {
          if (isCurrent && result) setPrepared({ key: prepKey, ...result })
        })
        .catch(() => {
          if (isCurrent) setFailedPrepKey(prepKey)
        })
    }, prepDelayMs)
    return () => {
      isCurrent = false
      window.clearTimeout(timer)
    }
  }, [prepKey, isPreparing])

  useEffect(() => {
    if (!project || !data) return
    const markKey = subjectMask ? subjectMarkKeyOf(project) : ''
    if (markKey === (project.subjectMarkKey ?? '')) return
    const region = markKey !== '' && subjectMask ? subjectImportanceRegion(subjectMask, data.image.width, data.image.height, project.crop, resolution) : null
    onSubjectMarkChange(withSubjectMark(data.weights, data.painted ?? new Uint8Array(data.weights.length), region), markKey)
  }, [project, data, subjectMask, resolution, onSubjectMarkChange])

  const image = data?.image
  const runDetection = useCallback(() => {
    if (!image) return
    abandonDetection()
    setDetection({ status: 'running', progress: null })
    void requestPersistentStorage()
    const detected = detectSubject(image, (progress) => setDetection({ status: 'running', progress }))
    const run: DetectionRun = { cancel: detected.cancel, stroke: null }
    detectionRunRef.current = run
    detected.result
      .then((mask) => {
        if (detectionRunRef.current !== run) return
        detectionRunRef.current = null
        setDetection(idleDetection)
        setModelCached(true)
        const corrected = withCorrections(mask, latestRef.current.subjectMask ?? mask, run.stroke)
        onMaskChange(corrected, encodeMaskPng(corrected))
      })
      .catch((error: unknown) => {
        if (detectionRunRef.current !== run) return
        detectionRunRef.current = null
        const kind = error instanceof SubjectDetectionError ? error.kind : 'failed'
        const message = error instanceof Error ? error.message : String(error)
        setDetection(kind === 'cancelled' ? idleDetection : { status: 'error', kind, message })
        const { settings: latestSettings, subjectMask: latestMask } = latestRef.current
        if (!latestMask && latestSettings) onSettingsChange({ ...latestSettings, enabled: false })
        isSubjectModelCached().then(setModelCached).catch(() => {})
      })
  }, [image, abandonDetection, onMaskChange, onSettingsChange, setDetection])

  const detectAfterQuestion = useCallback(() => {
    const latestSettings = latestRef.current.settings
    if (!latestSettings || (!modelCached && !window.confirm(downloadQuestion))) return
    onSettingsChange({ ...latestSettings, enabled: true })
    runDetection()
  }, [modelCached, onSettingsChange, runDetection])

  const notice = useMemo((): PortraitNoticeContent | undefined => {
    if (!settings) return undefined
    const onSwitchOff = () => onSettingsChange({ ...settings, enabled: false })
    if (hasPrepFailed) return { kind: 'prepFailed', onRetry: () => setFailedPrepKey(''), onSwitchOff }
    if (subjectMask) return undefined
    if (detection.status === 'error') return { kind: 'detectionFailed', errorKind: detection.kind, onRetry: detectAfterQuestion }
    if (!settings.enabled) return undefined
    if (detection.status === 'running') return { kind: 'detecting' }
    return { kind: 'noSubject', onDetect: support.supported ? detectAfterQuestion : undefined, onSwitchOff }
  }, [settings, hasPrepFailed, subjectMask, detection, support, onSettingsChange, detectAfterQuestion])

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
        isPreparing,
        notice,
        onEnable() {
          onSettingsChange({ ...settings, enabled: true })
          if (!hasMask) runDetection()
        },
        onSettingsChange,
        onDetectAgain: runDetection,
        onCancelDetection: () => detectionRunRef.current?.cancel(),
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
            onMaskChange(mask, stroke) {
              const run = detectionRunRef.current
              if (run) run.stroke = mergeStrokes(run.stroke, stroke)
              onMaskChange(mask, encodeMaskPng(mask))
            },
          }
        : undefined,
    }
  }, [project, data, settings, subjectMask, support, modelCached, detection, isPreparing, notice, current, onSettingsChange, onMaskChange, runDetection])

  return { isActive, preparedTarget: current?.target, isPreparing, notice, panel }
}
