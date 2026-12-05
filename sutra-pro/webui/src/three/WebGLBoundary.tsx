import { Component } from 'react'
import type { ReactNode } from 'react'

/** Catches a 3D view that cannot run — its chunk failed to load, WebGL is unavailable,
 *  or its context was lost — and shows `fallback` instead of black-screening the view.
 *  Suspense covers only the loading state; this covers failure. Sutra Pro stays usable
 *  without WebGL (deck + master brief). */
export class WebGLBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
