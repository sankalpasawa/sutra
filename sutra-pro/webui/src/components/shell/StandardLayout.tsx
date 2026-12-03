import type { ReactElement } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar } from './Sidebar'

/** The default app frame: full sidebar + main pane. */
export function StandardLayout(): ReactElement {
  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        <Outlet />
      </main>
    </div>
  )
}
