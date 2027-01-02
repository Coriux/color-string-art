import { useEffect, useState } from 'react'
import { sortLightToDark, suggestPalette } from '../engine/palette.ts'
import { hexToLinearRgb } from '../engine/color.ts'
import type { SolverEngine, Thread } from '../engine/types.ts'
import { storage } from '../platform/storage.ts'
import { ColorField } from './ColorField.tsx'

interface PaletteStepProps {
  target: Float32Array
  weights: Float32Array
  resolution: number
  background: string
  threads: Thread[]
  vividColors: boolean
  saturation: number
  engine: SolverEngine
  onEngineChange: (engine: SolverEngine) => void
  onBackgroundChange: (hex: string) => void
  onThreadsChange: (threads: Thread[]) => void
  onVividColorsChange: (vividColors: boolean) => void
}

const minimumCount = 3
const maximumCount = 6
const defaultCount = 4
const vividSwitchLabel = 'Vivid colors'
const engineOptions: { engine: SolverEngine; label: string }[] = [
  { engine: 'layered', label: 'Color (layered)' },
  { engine: 'classic', label: 'Classic black & white' },
]
const classicHint = 'Classic uses one black thread on a white board; each line goes where the picture is darkest.'
const vividSwitchHint =
  'Suggests clearly colored threads that occur in the picture plus one dark thread, and weighs color more strongly when computing. Switching on also sets Saturation in the Adjust step to +100 if it is at 0; switching off puts it back to 0. Press Suggest afterwards to update the colors.'

export function PaletteStep({
  target,
  weights,
  resolution,
  background,
  threads,
  vividColors,
  saturation,
  engine,
  onEngineChange,
  onBackgroundChange,
  onThreadsChange,
  onVividColorsChange,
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
      { vivid: vividColors, saturation },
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
    setLibrary((entries) => [...entries, { id: crypto.randomUUID(), name: 'New color', hex: '#808080' }])

  const handleDeleteLibraryEntry = (id: string) => {
    setLibrary((entries) => entries.filter((entry) => entry.id !== id))
    setLockedIds((ids) => ids.filter((entry) => entry !== id))
    setExcludedIds((ids) => ids.filter((entry) => entry !== id))
  }

  const handleSaveLibrary = async () => {
    await storage.saveLibrary(library.map((thread) => ({ ...thread })))
    onThreadsChange(threads.map((thread) => library.find((entry) => entry.id === thread.id) ?? thread))
    setStatusMessage('Library saved.')
  }

  const modeCard = (
    <div className="card stack">
      <h2>Mode</h2>
      <div className="segmented">
        {engineOptions.map((option) => (
          <button key={option.engine} type="button" aria-pressed={engine === option.engine} onClick={() => onEngineChange(option.engine)}>
            {option.label}
          </button>
        ))}
      </div>
      <p className="hint-text">{classicHint}</p>
    </div>
  )

  if (engine === 'classic') {
    return (
      <section className="step-panel">
        {modeCard}
        <div className="card stack">
          <h2>Thread and background</h2>
          <p className="row-item">
            <span className="swatch" style={{ background: threads[0]?.hex }} />
            <span className="row-name">Thread: {threads[0]?.name ?? 'Black'} (fixed)</span>
          </p>
          <p className="row-item">
            <span className="swatch" style={{ background: background }} />
            <span className="row-name">Background: White (fixed)</span>
          </p>
        </div>
      </section>
    )
  }

  return (
    <section className="step-panel">
      {modeCard}
      <div className="card stack">
        <h2>Background</h2>
        <ColorField label="Background" hex={background} onChange={onBackgroundChange} />
      </div>

      <div className="card stack">
        <h2>Color suggestion</h2>
        <div className="button-row">
          <label>
            <span>Number of colors</span>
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
          <button type="button" className="button-primary" onClick={handleSuggest} disabled={library.length === 0}>
            Suggest
          </button>
        </div>
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={vividColors}
            onChange={(event) => onVividColorsChange(event.target.checked)}
          />
          <span>{vividSwitchLabel}</span>
        </label>
        <p className="hint-text">{vividSwitchHint}</p>
      </div>

      <div className="card stack">
        <h2>Selected colors (light to dark)</h2>
        {threads.length === 0 && <p className="empty-state">No colors selected yet.</p>}
        <ol className="row-list">
          {threads.map((thread, index) => (
            <li key={thread.id} className="row-item">
              <span className="swatch" style={{ background: thread.hex }} />
              <span className="row-name">
                {thread.name} {thread.vendorCode ? `(${thread.vendorCode})` : ''}
              </span>
              <button
                type="button"
                className="button-small"
                aria-pressed={lockedIds.includes(thread.id)}
                onClick={() => toggle(lockedIds, setLockedIds, thread.id)}
              >
                Lock
              </button>
              <button type="button" className="button-ghost button-small" onClick={() => handleMove(index, -1)} disabled={index === 0}>
                Up
              </button>
              <button
                type="button"
                className="button-ghost button-small"
                onClick={() => handleMove(index, 1)}
                disabled={index === threads.length - 1}
              >
                Down
              </button>
              <button type="button" className="button-ghost button-danger button-small" onClick={() => handleRemove(thread.id)}>
                Remove
              </button>
            </li>
          ))}
        </ol>
      </div>

      <div className="card stack">
        <h2>Library</h2>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Color</th>
                <th>Vendor code</th>
                <th>Actions</th>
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
                      aria-label={`Vendor code ${thread.name}`}
                      value={thread.vendorCode ?? ''}
                      onChange={(event) => updateLibraryEntry(thread.id, { vendorCode: event.target.value || undefined })}
                    />
                  </td>
                  <td>
                    <div className="cell-actions">
                      <button
                        type="button"
                        className="button-small"
                        onClick={() => handleAdd(thread)}
                        disabled={threads.some((entry) => entry.id === thread.id)}
                      >
                        Add color
                      </button>
                      <button
                        type="button"
                        className="button-small"
                        aria-pressed={excludedIds.includes(thread.id)}
                        onClick={() => toggle(excludedIds, setExcludedIds, thread.id)}
                      >
                        Exclude
                      </button>
                      <button
                        type="button"
                        className="button-ghost button-danger button-small"
                        onClick={() => handleDeleteLibraryEntry(thread.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="button-row">
          <button type="button" onClick={handleAddLibraryEntry}>
            Add library entry
          </button>
          <button type="button" className="button-primary" onClick={handleSaveLibrary}>
            Save library
          </button>
        </div>
        {statusMessage && (
          <p role="status" className="banner banner-success">
            {statusMessage}
          </p>
        )}
      </div>
    </section>
  )
}
