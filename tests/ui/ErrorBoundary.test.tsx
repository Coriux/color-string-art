// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ErrorBoundary } from '../../src/ui/ErrorBoundary.tsx'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const Broken = () => {
  throw new Error('kaputt')
}

describe('ErrorBoundary', () => {
  it('renders children when nothing fails', () => {
    render(
      <ErrorBoundary>
        <p>Alles gut</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('Alles gut')).toBeTruthy()
  })

  it('shows the German fallback with a reload button when a child throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    )
    expect(screen.getByText('Es ist ein Fehler aufgetreten. Seite neu laden – dein Spann-Fortschritt ist gespeichert.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Neu laden' })).toBeTruthy()
  })
})
