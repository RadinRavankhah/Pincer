import { Component, type ErrorInfo, type ReactNode } from 'react'
import { BrandMark } from './icons'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

/** Last-resort recovery screen so a render bug never leaves a blank cutting room. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[roughcut] interface error', error, info.componentStack)
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children
    const message = this.state.error.message || 'An unexpected interface error occurred.'
    return (
      <div className="boot-screen">
        <div className="boot-card" role="alert">
          <div className="boot-brand">
            <BrandMark size={26} />
            <span className="brand-name">Roughcut</span>
          </div>
          <div className="empty-kicker">Interface error</div>
          <h1>Something went wrong in the cutting room</h1>
          <p>{message}</p>
          <div className="empty-actions">
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
              Reload Roughcut
            </button>
          </div>
          <p className="boot-fine">
            Your project folder is safe on disk. Reload to reopen the last saved cut.
          </p>
        </div>
      </div>
    )
  }
}
