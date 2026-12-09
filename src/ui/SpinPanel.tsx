import { useMemo, useState } from 'react'
import type { Project } from '../domain/project.ts'
import type { LayerSequence } from '../engine/types.ts'
import { SpinMode } from './SpinMode.tsx'
import { archivedSpinSource, currentSpinSource } from './spinSource.ts'

interface SpinPanelProps {
  project: Project
  getLatestProject: () => Project | undefined
  onProjectChange: (changes: Partial<Project>) => void
}

const currentValue = 'current'

const totalSteps = (sequences: LayerSequence[]): number =>
  sequences.reduce((sum, sequence) => sum + (sequence.steps.length > 0 ? sequence.steps.length + 1 : 0), 0)

const buildOptionLabels = (project: Project): Record<string, string> =>
  Object.fromEntries(
    Object.entries(project.archivedResults).map(([hash, archived]) => {
      const archivedAt = new Date(archived.archivedAt).toLocaleDateString('de-DE')
      const position = project.progressBySequencesHash[hash]?.position ?? 0
      return [hash, `Archiviert vom ${archivedAt} (Schritt ${position}/${totalSteps(archived.result.sequences)})`]
    }),
  )

export function SpinPanel({ project, getLatestProject, onProjectChange }: SpinPanelProps) {
  const currentSource = currentSpinSource(project)
  const optionLabels = useMemo(() => buildOptionLabels(project), [project.archivedResults, project.progressBySequencesHash])
  const archivedHashes = Object.keys(project.archivedResults)
  const [selection, setSelection] = useState(currentSource ? currentValue : (archivedHashes[0] ?? currentValue))
  const source = selection === currentValue ? currentSource : archivedSpinSource(project, selection)
  const activeSource = source ?? currentSource ?? archivedSpinSource(project, archivedHashes[0])
  if (!activeSource) return null
  const activeHash = activeSource.result.sequencesHash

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
                {optionLabels[hash]}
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
