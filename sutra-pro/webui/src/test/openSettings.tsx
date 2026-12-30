/** Mount a Settings screen or group "as served" against the live harness: the boot block is written (no
 *  `vi.mock` of the config), `fetch` and `EventSource` are the harness's, and the module graph is fresh so the real config / client read that boot
 *  block and the shared team list starts empty. Test-only.
 *
 *  `closeSettings()` belongs in `afterEach`: it puts the real `fetch` back and removes the boot block. */
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { bootServed, LISTS, routeFetch } from './liveHarness'
import type { Harness, RouteTable } from './liveHarness'

let open: { h: Harness; unboot: () => void } | null = null

/** Serve `table`, import the module graph fresh, and render what `build` returns (it gets the freshly imported modules' loader). */
export async function openServed(table: RouteTable, build: () => Promise<ReactElement>, entry = '/settings'): Promise<Harness> {
  const unboot = bootServed()
  const h = routeFetch({ ...LISTS, ...table })
  open = { h, unboot }
  vi.resetModules()
  const element = await build()
  render(<MemoryRouter initialEntries={[entry]}>{element}</MemoryRouter>)
  return h
}

/** The whole Settings screen. `entry` is the address inside the router (`/settings`, `/settings?group=notes`). */
export function openSettings(table: RouteTable, entry = '/settings'): Promise<Harness> {
  return openServed(
    table,
    async () => {
      const { SettingsScreen } = await import('../screens/SettingsScreen')
      return <SettingsScreen />
    },
    entry,
  )
}

export function closeSettings(): void {
  if (!open) return
  open.h.restore()
  open.unboot()
  open = null
  vi.resetModules()
}
