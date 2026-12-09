import { Component } from 'react'
import type { ReactNode } from 'react'

const errorText = 'Es ist ein Fehler aufgetreten. Seite neu laden – dein Spann-Fortschritt ist gespeichert.'

interface ErrorBoundaryState {
  hasError: boolean
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <main className="app">
        <p role="alert">{errorText}</p>
        <button type="button" onClick={() => window.location.reload()}>
          Neu laden
        </button>
      </main>
    )
  }
}
