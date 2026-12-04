import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

/** Keeps one broken screen from taking down the whole app: on a render error it
 *  shows a recoverable message instead of a black screen, and the shell stays put.
 *  (Deck + master brief: Sutra Pro stays usable, with graceful fallbacks.) */
export class RouteErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[sutra] screen error', error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="screen-error" role="alert">
          <h2 className="bric">This screen hit a snag</h2>
          <p>{this.state.error.message || 'Something went wrong rendering this view.'}</p>
          <button type="button" className="gbtn" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
