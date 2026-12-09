import { useEffect, useState } from 'react'
import { sortLightToDark, suggestPalette } from '../engine/palette.ts'
import { hexToLinearRgb } from '../engine/color.ts'
import type { Thread } from '../engine/types.ts'
import { storage } from '../platform/storage.ts'
import { ColorField } from './ColorField.tsx'

interface PaletteStepProps {
  target: Float32Array
  weights: Float32Array
  resolution: number
  background: string
  threads: Thread[]
  onBackgroundChange: (hex: string) => void
  onThreadsChange: (threads: Thread[]) => void
}

const minimumCount = 3
const maximumCount = 6
const defaultCount = 4

export function PaletteStep({
  target,
  weights,
  resolution,
  background,
  threads,
  onBackgroundChange,
  onThreadsChange,
}: PaletteStepProps) {
  const [library, setLibrary] = useState<Thread[]>([])
  const [count, setCount] = useState(defaultCount)
  const [lockedIds, setLockedIds] = useState<string[]>([])
  const [excludedIds, setExcludedIds] = useState<string[]>([])
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  useEffect(() => {
    let isCurrent = true
    storage.loadLibrary().then((loaded) => {
      if (isCurrent) setLibrary(loaded.map((thread) => ({ ...thread })))
    })
    return () => {
      isCurrent = false
    }
  }, [])

  const toggle = (ids: string[], setIds: (next: string[]) => void, id: string) =>
    setIds(ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id])

  const handleSuggest = () => {
    const suggestion = suggestPalette(
      target,
      weights,
      resolution,
      library,
      hexToLinearRgb(background),
      count,
      lockedIds,
      excludedIds,
    )
    onThreadsChange(sortLightToDark(suggestion))
  }

  const handleMove = (index: number, offset: -1 | 1) => {
    const swapIndex = index + offset
    if (swapIndex < 0 || swapIndex >= threads.length) return
    const reordered = threads.slice()
    ;[reordered[index], reordered[swapIndex]] = [reordered[swapIndex], reordered[index]]
    onThreadsChange(reordered)
  }

  const handleRemove = (id: string) => {
    onThreadsChange(threads.filter((thread) => thread.id !== id))
    setLockedIds((ids) => ids.filter((entry) => entry !== id))
  }

  const handleAdd = (thread: Thread) => {
    if (threads.some((entry) => entry.id === thread.id)) return
    onThreadsChange([...threads, { ...thread }])
  }

  const updateLibraryEntry = (id: string, changes: Partial<Thread>) =>
    setLibrary((entries) => entries.map((entry) => (entry.id === id ? { ...entry, ...changes } : entry)))

  const handleAddLibraryEntry = () =>
    setLibrary((entries) => [...entries, { id: crypto.randomUUID(), name: 'Neue Farbe', hex: '#808080' }])

  const handleDeleteLibraryEntry = (id: string) => {
    setLibrary((entries) => entries.filter((entry) => entry.id !== id))
    setLockedIds((ids) => ids.filter((entry) => entry !== id))
    setExcludedIds((ids) => ids.filter((entry) => entry !== id))
  }

  const handleSaveLibrary = async () => {
    await storage.saveLibrary(library.map((thread) => ({ ...thread })))
    onThreadsChange(threads.map((thread) => library.find((entry) => entry.id === thread.id) ?? thread))
    setStatusMessage('Bibliothek gespeichert.')
  }

  return (
    <section className="step-panel">
      <h2>Hintergrund</h2>
      <ColorField label="Hintergrund" hex={background} onChange={onBackgroundChange} />

      <h2>Farbvorschlag</h2>
      <div className="button-row">
        <label>
          <span>Anzahl Farben</span>
          <select value={count} onChange={(event) => setCount(Number(event.target.value))}>
            {Array.from({ length: maximumCount - minimumCount + 1 }, (_, offset) => minimumCount + offset).map(
              (value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ),
            )}
          </select>
        </label>
        <button type="button" onClick={handleSuggest} disabled={library.length === 0}>
          Vorschlagen
        </button>
      </div>

      <h2>Gewählte Farben (hell nach dunkel)</h2>
      {threads.length === 0 && <p>Noch keine Farben gewählt.</p>}
      <ol className="thread-list">
        {threads.map((thread, index) => (
          <li key={thread.id}>
            <span className="swatch" style={{ background: thread.hex }} />
            <span>
              {thread.name} {thread.vendorCode ? `(${thread.vendorCode})` : ''}
            </span>
            <button type="button" aria-pressed={lockedIds.includes(thread.id)} onClick={() => toggle(lockedIds, setLockedIds, thread.id)}>
              Sperren
            </button>
            <button type="button" onClick={() => handleMove(index, -1)} disabled={index === 0}>
              Hoch
            </button>
            <button type="button" onClick={() => handleMove(index, 1)} disabled={index === threads.length - 1}>
              Runter
            </button>
            <button type="button" onClick={() => handleRemove(thread.id)}>
              Entfernen
            </button>
          </li>
        ))}
      </ol>

      <h2>Bibliothek</h2>
      <table className="library-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Farbe</th>
            <th>Herstellernummer</th>
            <th>Aktionen</th>
          </tr>
        </thead>
        <tbody>
          {library.map((thread) => (
            <tr key={thread.id}>
              <td>
                <input
                  type="text"
                  aria-label={`Name ${thread.name}`}
                  value={thread.name}
                  onChange={(event) => updateLibraryEntry(thread.id, { name: event.target.value })}
                />
              </td>
              <td>
                <ColorField
                  label={thread.name}
                  hex={thread.hex}
                  onChange={(hex) => updateLibraryEntry(thread.id, { hex })}
                />
              </td>
              <td>
                <input
                  type="text"
                  aria-label={`Herstellernummer ${thread.name}`}
                  value={thread.vendorCode ?? ''}
                  onChange={(event) => updateLibraryEntry(thread.id, { vendorCode: event.target.value || undefined })}
                />
              </td>
              <td>
                <button type="button" onClick={() => handleAdd(thread)} disabled={threads.some((entry) => entry.id === thread.id)}>
                  Farbe hinzufügen
                </button>
                <button type="button" aria-pressed={excludedIds.includes(thread.id)} onClick={() => toggle(excludedIds, setExcludedIds, thread.id)}>
                  Ausschließen
                </button>
                <button type="button" onClick={() => handleDeleteLibraryEntry(thread.id)}>
                  Löschen
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="button-row">
        <button type="button" onClick={handleAddLibraryEntry}>
          Bibliothekseintrag anlegen
        </button>
        <button type="button" onClick={handleSaveLibrary}>
          Bibliothek speichern
        </button>
      </div>
      {statusMessage && <p role="status">{statusMessage}</p>}
    </section>
  )
}
