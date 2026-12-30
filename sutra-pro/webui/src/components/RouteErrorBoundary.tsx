import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { Button } from './ui/Button'
import { Disclosure } from './ui/Disclosure'
import { Failed } from './ui/States'

/** Keeps one broken page from taking down the whole app: the page says so, with a way on, and the sidebar stays. What the program said is there for
 *  whoever is asked for help. */
export class RouteErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[sutra] screen error', error, info.componentStack)
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <section className="k-pg" aria-label="This page could not be shown">
        <div className="k-bd">
          <Failed title="This page could not be shown" text="Something in it went wrong. Nothing of your work is lost." onRetry={() => this.setState({ error: null })}>
            {/* a page whose own file did not arrive comes only with the whole app */}
            <Button look="ghost" onClick={() => window.location.reload()}>
              Load the app again
            </Button>
          </Failed>
          <Disclosure title="What the program said">
            <p className="k-t13 k-m k-wrap">{String(this.state.error)}</p>
          </Disclosure>
        </div>
      </section>
    )
  }
}
