import { Component } from 'react'
import type { ReactNode } from 'react'

const errorText = 'Something went wrong. Reload the page – your stringing progress is saved.'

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
        <p role="alert" className="banner banner-danger">
          {errorText}
        </p>
        <button type="button" className="button-primary" onClick={() => window.location.reload()}>
          Reload
        </button>
      </main>
    )
  }
}
