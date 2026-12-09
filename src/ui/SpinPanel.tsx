import { useState } from 'react'
import { buildSpinSteps } from '../domain/spinSteps.ts'
import type { Project } from '../domain/project.ts'
import { SpinMode } from './SpinMode.tsx'
import { archivedSpinSource, currentSpinSource } from './spinSource.ts'
import type { SpinSource } from './spinSource.ts'

interface SpinPanelProps {
  project: Project
  getLatestProject: () => Project | undefined
  onProjectChange: (changes: Partial<Project>) => void
}

const currentValue = 'current'

const totalSteps = (source: SpinSource): number =>
  buildSpinSteps(source.result.sequences, source.threads, source.numbering, source.frame.pinCount).length

export function SpinPanel({ project, getLatestProject, onProjectChange }: SpinPanelProps) {
  const currentSource = currentSpinSource(project)
  const archivedHashes = Object.keys(project.archivedResults)
  const [selection, setSelection] = useState(currentSource ? currentValue : (archivedHashes[0] ?? currentValue))
  const source = selection === currentValue ? currentSource : archivedSpinSource(project, selection)
  const activeSource = source ?? currentSource ?? archivedSpinSource(project, archivedHashes[0])
  if (!activeSource) return null
  const activeHash = activeSource.result.sequencesHash

  const optionLabel = (hash: string): string => {
    const archivedSource = archivedSpinSource(project, hash)!
    const archivedAt = new Date(project.archivedResults[hash].archivedAt).toLocaleDateString('de-DE')
    const position = project.progressBySequencesHash[hash]?.position ?? 0
    return `Archiviert vom ${archivedAt} (Schritt ${position}/${totalSteps(archivedSource)})`
  }

  return (
    <>
      {archivedHashes.length > 0 && (
        <label className="spin-sequence-select">
          Folge:{' '}
          <select
            value={selection === currentValue ? currentValue : activeHash}
            onChange={(event) => {
              setSelection(event.target.value)
              event.target.blur()
            }}
          >
            {currentSource && <option value={currentValue}>Aktuell</option>}
            {archivedHashes.map((hash) => (
              <option key={hash} value={hash}>
                {optionLabel(hash)}
              </option>
            ))}
          </select>
        </label>
      )}
      {activeSource.threadsMayDiffer && (
        <p role="alert">Farben wurden nach dieser Berechnung geändert – Farbnamen können abweichen.</p>
      )}
      <SpinMode
        key={activeHash}
        project={project}
        source={activeSource}
        getLatestProject={getLatestProject}
        onProjectChange={onProjectChange}
      />
    </>
  )
}
