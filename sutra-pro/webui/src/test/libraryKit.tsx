/** Mount the Library as the served app does: the boot block is written first (no module mock of the config), every URL the
 *  screen asks goes through `routeFetch` by exact method + path + query, and the address is shown so a test can read it. Test-only. */
import { render } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { vi } from 'vitest'
import { bootServed, routeFetch } from './liveHarness'
import type { Harness, RouteTable } from './liveHarness'
import { DEPARTMENTS, SHARED_STATUS, libraryPage, templateRows, wireTrial } from './fixtures/library'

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

/** The reads every shelf makes: what is on the two others, the results, the teams and the shared library. `templates` and `skills` are the first pages. */
export const libraryReads = (over: RouteTable = {}): RouteTable => ({
  'GET /api/vault/library?kind=template&offset=0&limit=1': libraryPage('template', templateRows(1, 1), 3, 0, 1, { base: 1, starter: 1, agent: 1, all: 3 }),
  'GET /api/vault/library?kind=skill&offset=0&limit=1': libraryPage('skill', [wireTrial(1)], 2, 0, 1, { agent: 2 }),
  'GET /api/vault/library?kind=template&offset=0&limit=10': libraryPage('template', templateRows(1, 3), 3, 0, 10, { base: 1, starter: 1, agent: 1, all: 3 }),
  'GET /api/vault/library?kind=skill&offset=0&limit=10': libraryPage('skill', [wireTrial(1), wireTrial(2)], 2, 0, 10, { agent: 2, proven: 0, provisional: 2, dropped: 0 }),
  'GET /api/results': [],
  'GET /api/departments': DEPARTMENTS,
  'GET /api/needs-you': [],
  'GET /api/shared-library?dept=web': SHARED_STATUS,
  ...over,
})

/** The reads of the open shelf, without the ones every shelf makes. */
export const listed = (net: Harness, kind: 'template' | 'skill'): string[] =>
  net
    .calls()
    .map((c) => c.url)
    .filter((u) => u.startsWith(`/api/vault/library?kind=${kind}`) && !u.endsWith('limit=1'))
    .map((u) => u.replace(`/api/vault/library?kind=${kind}&`, ''))

/** `entry` is the address the person opens, e.g. `/library?tab=skills`. */
export async function mountLibrary(entry: string, table: RouteTable = {}): Promise<Mounted> {
  const net = routeFetch(libraryReads(table))
  const unboot = bootServed()
  current = { net, unboot }
  vi.resetModules()
  const { LibraryScreen } = await import('../screens/LibraryScreen')
  const { SendingToast } = await import('../components/shell/SendingToast')
  const view = render(
    <MemoryRouter initialEntries={[entry]}>
      <LibraryScreen />
      <SendingToast />
      <Where />
    </MemoryRouter>,
  )
  return { net, unmount: view.unmount }
}
