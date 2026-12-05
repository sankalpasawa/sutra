/** Mount the Library as the served app does: the boot block is written first (so `LIVE` is true with no module mock), every URL the
 *  screen asks goes through `routeFetch` by exact method + path + query, and the address is shown so a test can read it. Test-only. */
import { render } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { vi } from 'vitest'
import { bootServed, routeFetch } from './liveHarness'
import type { Harness, RouteTable } from './liveHarness'

interface Probe {
  where: string
  /** Every change of address, in order: `PUSH /library?page=2`, `REPLACE /library?tab=templates`, `POP /library?page=3` (the first is the entry the person opened). */
  trail: string[]
  back: () => void
}
const probe = (): Probe => ((globalThis as { __probe?: Probe }).__probe ??= { where: '', trail: [], back: () => {} })

function Where(): null {
  const loc = useLocation()
  const type = useNavigationType()
  const navigate = useNavigate()
  const p = probe()
  const now = `${loc.pathname}${loc.search}`
  p.back = () => navigate(-1)
  if (p.where !== now || p.trail.length === 0) p.trail.push(`${type} ${now}`)
  p.where = now
  return null
}

/** The address now, as `/library?tab=templates&q=prd`. */
export const where = (): string => probe().where

/** How the address changed, one `TYPE /path?query` per change: what tells a push (Back returns here) from a replace (Back skips it). */
export const trail = (): string[] => [...probe().trail]

/** The browser's Back button. */
export const back = (): void => probe().back()

export interface Mounted {
  net: Harness
  unmount: () => void
}

let current: { net: Harness; unboot: () => void } | null = null

export function teardownLibrary(): void {
  delete (globalThis as { __probe?: Probe }).__probe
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
