/** Mount the Raw chat screen "as served" against the live harness: the boot block is written (no `vi.mock` of the config),
 *  `fetch` and `EventSource` are the harness's, and the module graph is fresh so the real config / client read that boot block.
 *  The tests of /raw share it, with the wire rows they all build. Test-only.
 *
 *  `closeRaw()` belongs in `afterEach`: it puts the real `fetch` back and removes the boot block. */
import { render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import { bootServed, LISTS, routeFetch } from './liveHarness'
import type { Harness, RouteTable } from './liveHarness'

/** The router's address as the screen leaves it. */
function Probe() {
  const l = useLocation()
  return <div data-testid="loc">{l.pathname + l.search}</div>
}
export const where = (): string => screen.getByTestId('loc').textContent ?? ''

let open: { h: Harness; unboot: () => void } | null = null

/** `entry` is the address inside the router (`/raw`, `/raw?team=web&run=r1`); `extra` is drawn beside the screen (a link a test follows). */
export async function openRaw(table: RouteTable, entry = '/raw', extra: ReactNode = null): Promise<Harness> {
  const unboot = bootServed()
  const h = routeFetch({ ...LISTS, ...table })
  open = { h, unboot }
  vi.resetModules()
  const { RawChatScreen } = await import('../screens/RawChatScreen')
  render(
    <MemoryRouter initialEntries={[entry]}>
      {extra}
      <RawChatScreen />
      <Probe />
    </MemoryRouter>,
  )
  return h
}

export function closeRaw(): void {
  if (!open) return
  open.h.restore()
  open.unboot()
  open = null
  vi.resetModules()
}

/** One row of GET /api/calls. */
export function callRow(id: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    t: '10:14:05',
    seconds: 2,
    fn: 'identity',
    kept: true,
    step: 1,
    cycle: 0,
    atom: null,
    model: 'claude-sonnet-5-6',
    provider: 'claude',
    usd: 0.02,
    tokens: { input: 1200, output: 90 },
    reason: null,
    reply_preview: `{"say": "Answer ${id}", "next": "Adaptation"}`,
    ...over,
  }
}

/** One row of GET /api/calls for a call whose words were not kept. */
export function unkeptRow(n: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { id: null, ref: `u${n}`, kept: false, ok: true, t: '10:20:00', seconds: 40, fn: 'identity', model: 'claude-sonnet-5-6', provider: 'claude', usd: 0.1, tokens: { input: 5000, output: 300 }, ...over }
}

/** The whole record that GET /api/call answers. */
export function fullCall(id: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...callRow(id), system: 'You are the chief of staff.', prompt: 'Ask for the next step', raw: `{"say": "Answer ${id}", "next": "Adaptation"}`, reply: { say: `Answer ${id}`, next: 'Adaptation' }, ...over }
}

/** The answer of GET /api/calls: `rows` of a run that has `total` calls. */
export function callsPage(rows: Record<string, unknown>[], over: Record<string, unknown> = {}): Record<string, unknown> {
  const total = (over.total as number | undefined) ?? rows.length
  return { total, unkept: 0, matched: total, offset: 0, limit: 50, q: '', usd: 1.5, fns: [{ fn: 'identity', calls: total }], after: null, calls: rows, project: { name: 'Web', deleted: false }, run: 'r1', mode: 'live', live: false, ...over }
}

/** GET /api/calls of the team `web` and its run `r1`, with more to ask for (`&fn=audit`). */
export const callsUrl = (more = '', o: { run?: string; offset?: number } = {}): string => `GET /api/calls?dept=web${o.run === '' ? '' : `&run=${o.run ?? 'r1'}`}${more}&offset=${o.offset ?? 0}&limit=50&order=new`

/** A server with one team, `web`, and its run `r1` with two calls. */
export const WEB: RouteTable = {
  'GET /api/departments': [{ id: 'web', name: 'Web' }],
  'GET /api/runlist?dept=web': { live: '', runs: [{ id: 'r1', title: 'Launch', status: 'done', when: '2026-05-02T12:00:00' }] },
  [callsUrl()]: callsPage([callRow(2, { fn: 'audit' }), callRow(1)], { fns: [{ fn: 'identity', calls: 1 }, { fn: 'audit', calls: 1 }] }),
  'GET /api/call?dept=web&run=r1&id=1': fullCall(1),
  'GET /api/call?dept=web&run=r1&id=2': fullCall(2, { fn: 'audit' }),
}
export const ENTRY = '/raw?team=web&run=r1'

export const calls = (): HTMLElement => screen.getByRole('navigation', { name: 'The calls' })
/** The lines of the list, in their order. */
export const heads = (): string[] => within(calls()).queryAllByRole('button').filter((b) => b.hasAttribute('aria-pressed')).map((b) => b.title)
export const pane = (): HTMLElement => screen.getByRole('article', { name: 'The open one' })
export const asked = (h: Harness, prefix: string): string[] => h.calls().filter((c) => c.url.startsWith(prefix)).map((c) => `${c.method} ${c.url}`)
