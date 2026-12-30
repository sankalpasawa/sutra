/** Mount the Work screen "as served" against the live harness: the boot block is written (the PUT of a tag edit carries the token),
 *  `fetch` and `EventSource` are the harness's, and the module graph is fresh. The address is the router's, so a test reads where the
 *  screen put the page and the filters (`#/work?...`) from the probe. Test-only.
 *
 *  `closeWork()` belongs in `afterEach`: it puts the real `fetch` back and removes the boot block. */
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import { bootServed, routeFetch } from './liveHarness'
import type { Harness, RouteTable } from './liveHarness'

let open: { h: Harness; unboot: () => void } | null = null

/** The router's address (path and query) as the screen leaves it. */
function Probe() {
  const l = useLocation()
  return <div data-testid="loc">{l.pathname + l.search}</div>
}

/** One row of GET /api/work (WorkService.items). */
export function workRow(n: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'project',
    id: `prj_${String(n).padStart(12, '0')}`,
    title: `Project ${n}`,
    status: 'done',
    status_word: 'Done',
    team: '',
    request: '',
    created_at: '2026-12-01T09:00:00Z',
    started_at: '2026-12-01T09:00:00Z',
    ended_at: '2026-12-01T10:00:00Z',
    usd: null,
    tags: [],
    link: `/p/prj_${String(n).padStart(12, '0')}`,
    ...over,
  }
}

/** A task row: its team is `dept` (the id), shown as `team` (the name). The server's `link` is the old page and is never followed. */
export function taskRow(n: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return workRow(n, {
    kind: 'task',
    id: `tsk_${String(n).padStart(12, '0')}`,
    title: `Task ${n}`,
    team: 'Web design',
    dept: 'web-design',
    archived: false,
    link: '/d/web-design/',
    ...over,
  })
}

/** An answer of GET /api/work/count: how many rows the filters list, and how many stand in each state. */
export function counted(total: number, states: Partial<Record<'live' | 'ask' | 'done' | 'stopped', number>> = {}, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { total, states: { live: 0, ask: 0, done: total, stopped: 0, ...states }, usd: 0, since: total ? '2026-05-01T06:30:00Z' : null, ...over }
}

/** The names of the rows on screen, in their order. */
export const titles = (): string[] =>
  within(screen.getByRole('table', { name: 'Your work' }))
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('button')[0]?.querySelector('[title]')?.textContent ?? '')
export const where = (): string => screen.getByTestId('loc').textContent ?? ''

export interface OpenOptions {
  /** The address inside the router (`/work`, `/work?tag=ops&page=2`). */
  entry?: string
}

export async function openWork(table: RouteTable, o: OpenOptions = {}): Promise<Harness> {
  const unboot = bootServed()
  const h = routeFetch(table)
  open = { h, unboot }
  vi.resetModules()
  const { WorkScreen } = await import('../screens/WorkScreen')
  render(
    <MemoryRouter initialEntries={[o.entry ?? '/work']}>
      <Routes>
        <Route path="/work" element={<WorkScreen />} />
        <Route path="/team/:deptId" element={<div>team page</div>} />
        <Route path="/project/:id" element={<div>project page</div>} />
        <Route path="/reports/:taskId" element={<div>report page</div>} />
        <Route path="/" element={<div>start page</div>} />
      </Routes>
      <Probe />
    </MemoryRouter>,
  )
  return h
}

export function closeWork(): void {
  if (!open) return
  open.h.restore()
  open.unboot()
  open = null
  vi.resetModules()
}
