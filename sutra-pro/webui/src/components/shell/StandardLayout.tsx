import type { ReactElement } from 'react'
import { Sidebar } from './Sidebar'
import { AnimatedOutlet } from '../../motion/AnimatedOutlet'

/** The default app frame: full sidebar + animated main pane. */
export function StandardLayout(): ReactElement {
  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        <AnimatedOutlet />
      </main>
    </div>
  )
}
