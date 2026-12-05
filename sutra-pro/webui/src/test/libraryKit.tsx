/** Mount the Library as the served app does: the boot block is written first (so `LIVE` is true with no module mock), every URL the
 *  screen asks goes through `routeFetch` by exact method + path + query, and the address is shown so a test can read it. Test-only. */
import { render } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import { bootServed, routeFetch } from './liveHarness'
import type { Harness, RouteTable } from './liveHarness'

function Where(): null {
  const loc = useLocation()
  ;(globalThis as { __where?: string }).__where = `${loc.pathname}${loc.search}`
  return null
}

/** The address now, as `/library?tab=templates&q=prd`. */
export const where = (): string => (globalThis as { __where?: string }).__where ?? ''

export interface Mounted {
  net: Harness
  unmount: () => void
}

let current: { net: Harness; unboot: () => void } | null = null

export function teardownLibrary(): void {
  current?.net.restore()
  current?.unboot()
  current = null
  vi.resetModules()
}

/** `entry` is the address the person opens, e.g. `/library?tab=skills`. */
export async function mountLibrary(entry: string, table: RouteTable): Promise<Mounted> {
  const net = routeFetch(table)
  const unboot = bootServed()
  current = { net, unboot }
  vi.resetModules()
  const { LibraryScreen } = await import('../screens/LibraryScreen')
  const view = render(
    <MemoryRouter initialEntries={[entry]}>
      <LibraryScreen />
      <Where />
    </MemoryRouter>,
  )
  return { net, unmount: view.unmount }
}
