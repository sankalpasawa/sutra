import { Component } from 'react'
import type { ReactNode } from 'react'
import { Button } from '../components/ui/Button'

/** Catches a picture that cannot run (its chunk failed to load, WebGL is unavailable, or the graphics card took it away and did not give it back)
 *  and shows `fallback` in its place, with one line over it that says so and a way to draw it again. Suspense covers only the loading state; this
 *  covers failure. `onAgain`: what has to be fetched anew before it is drawn again. */
export class WebGLBoundary extends Component<{ fallback: ReactNode; children: ReactNode; onAgain?: () => void }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  again = (): void => {
    this.props.onAgain?.()
    this.setState({ failed: false })
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return (
      <div className="gl-off">
        <p role="status">
          The picture could not be drawn.{' '}
          <Button look="ghost" small onClick={this.again}>Show it again</Button>
        </p>
        {this.props.fallback}
      </div>
    )
  }
}
