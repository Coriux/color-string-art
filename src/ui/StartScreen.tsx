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
      <div className="start-actions">
        <h2>Projects</h2>
        <button type="button" className="button-primary" onClick={onCreate}>
          New project
        </button>
      </div>
      {errorMessage && (
        <p role="alert" className="banner banner-danger">
          {errorMessage}
        </p>
      )}
      {projects.length === 0 && <p className="empty-state">No saved projects yet.</p>}
      <ul className="project-list">
        {projects.map((project) => (
          <li key={project.id} className="project-item">
            <span className="project-item-name">
              {project.name} ({new Date(project.createdAt).toLocaleDateString('en-GB')})
            </span>
            <button type="button" className="button-primary" onClick={() => onOpen(project.id)}>
              Open
            </button>
          </li>
        ))}
      </ul>
      <div className="card">
        <label>
          <span>Import project (JSON)</span>
          <input type="file" accept="application/json,.json" onChange={handleImport} />
        </label>
      </div>
    </section>
  )
}
