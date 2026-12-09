import type { ChangeEvent } from 'react'
import type { ProjectSummary } from '../platform/storage.ts'

interface StartScreenProps {
  projects: ProjectSummary[]
  errorMessage: string | null
  onOpen: (id: string) => void
  onImport: (file: File) => void
  onCreate: () => void
}

export function StartScreen({ projects, errorMessage, onOpen, onImport, onCreate }: StartScreenProps) {
  const handleImport = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) onImport(file)
  }

  return (
    <section className="step-panel">
      <h2>Projekte</h2>
      <div className="button-row">
        <button type="button" onClick={onCreate}>
          Neues Projekt
        </button>
        <label>
          <span>Projekt importieren (JSON)</span>
          <input type="file" accept="application/json,.json" onChange={handleImport} />
        </label>
      </div>
      {errorMessage && <p role="alert">{errorMessage}</p>}
      {projects.length === 0 && <p>Noch keine gespeicherten Projekte.</p>}
      <ul className="project-list">
        {projects.map((project) => (
          <li key={project.id}>
            <span>
              {project.name} ({new Date(project.createdAt).toLocaleDateString('de-DE')})
            </span>
            <button type="button" onClick={() => onOpen(project.id)}>
              Öffnen
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
