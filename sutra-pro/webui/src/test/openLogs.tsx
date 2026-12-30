/** Mount the Logs screen "as served" against the live harness: the boot block is written (no `vi.mock` of the config), `fetch` and
 *  `EventSource` are the harness's, and the module graph is fresh so the real config / client read that boot block. Test-only.
 *
 *  `closeLogs()` belongs in `afterEach`: it puts the real `fetch` back and removes the boot block. */
import { render } from '@testing-library/react'
import { HashRouter, MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { bootServed, LISTS, routeFetch } from './liveHarness'
import type { Harness, RouteTable } from './liveHarness'

let open: { h: Harness; unboot: () => void; hash: string } | null = null

export interface OpenOptions {
  /** The address inside the router (`/logs`, `/logs?tab=usage`). */
  entry?: string
  /** Mount under a HashRouter, as the app does, so a link's href reads `#/team/...`. Default: a MemoryRouter. */
  hash?: boolean
}

export async function openLogs(table: RouteTable, o: OpenOptions = {}): Promise<Harness> {
  const entry = o.entry ?? '/logs'
  const unboot = bootServed()
  const h = routeFetch({ ...LISTS, ...table })
  open = { h, unboot, hash: window.location.hash }
  vi.resetModules()
  const { LogsScreen } = await import('../screens/LogsScreen')
  if (o.hash) {
    window.location.hash = `#${entry}`
    render(
      <HashRouter>
        <LogsScreen />
      </HashRouter>,
    )
  } else {
    render(
      <MemoryRouter initialEntries={[entry]}>
        <LogsScreen />
      </MemoryRouter>,
    )
  }
  return h
}

export function closeLogs(): void {
  if (!open) return
  open.h.restore()
  open.unboot()
  window.location.hash = open.hash
  open = null
  vi.resetModules()
}
