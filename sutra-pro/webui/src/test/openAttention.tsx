/** Mount Attention "as served" against the live harness, on its real address, with the Recipes page and a probe of the address beside it. The reads a
 *  row may add (its map, its money) are not in the table unless a test puts them there: the page must stand without them. The project of `question()` has
 *  no run.
 *  `closeAttention()` belongs in `afterEach`. Test-only. */
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { vi } from 'vitest'
import { bootServed, errorEnvelope, routeFetch } from './liveHarness'
import type { Harness, RouteTable } from './liveHarness'
import { SANDBOX_MAC, asJson } from './fixtures/sandbox'

let opened: { h: Harness; unboot: () => void } | null = null

function Probe() {
  const l = useLocation()
  return <div data-testid="loc">{l.pathname + l.search}</div>
}
export const where = (): string => screen.getByTestId('loc').textContent ?? ''

export const question = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  message_id: 42,
  session_id: 'cs_dept_inbox',
  kind: 'question',
  dept_id: 'inbox',
  dept_name: 'Inbox digest',
  text: 'Keep working, or take it as it is?\nOption 1: Keep working\nOption 2: Take it as it is',
  options: ['Keep working', 'Take it as it is'],
  asked_at: '2026-12-04T09:00:00Z',
  waiting_s: 240,
  stale: false,
  ...over,
})

export const change = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  message_id: 60,
  session_id: 'cs_org',
  kind: 'approval',
  text: 'Add a new team, Pulse, to your org?',
  options: ['Approve', 'Not now'],
  change_id: 'chg-1042',
  asked_at: '2026-12-03T09:00:00Z',
  waiting_s: 90000,
  stale: true,
  ...over,
})

export const stopped = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'problem',
  tone: 'err',
  task_id: 'tsk_0a1b2c3d4e5f',
  dept_id: 'sorting',
  dept_name: 'Sorting',
  title: 'Sort the inbox by sender',
  status: 'crashed',
  text: 'Sorting ran into a problem on "Sort the inbox by sender"',
  outcome: 'the test failed twice in a row',
  at: '2026-12-04T07:30:00Z',
  since_s: 7200,
  retry: true,
  ...over,
})

export const finished = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'finished',
  tone: 'ok',
  task_id: `tsk_${String(n).padStart(12, '0')}`,
  dept_id: `team-${n}`,
  dept_name: `Team ${n}`,
  title: `Work ${n}`,
  status: 'done',
  text: `Team ${n} finished`,
  outcome: '',
  at: new Date(Date.UTC(2026, 11, 4, 12, 60 - n)).toISOString(),
  since_s: 100 + n,
  retry: false,
  ...over,
})

export async function openAttention(needs: unknown, heads: unknown, more: RouteTable = {}, entry = '/attention'): Promise<Harness> {
  const unboot = bootServed()
  const h = routeFetch({
    'GET /api/needs-you': needs as never,
    'GET /api/heads-up': heads as never,
    'GET /api/results': [],
    'GET /api/ops/attention': { quiet_hours: null, nudges_per_hour: 0 },
    'GET /api/limits': {},
    'GET /api/departments': [],
    'GET /api/engine/sandbox': asJson(SANDBOX_MAC),
    'GET /api/state?dept=inbox&since=1000000000': () => errorEnvelope(404, 'not_found', 'no run'),
    ...more,
  })
  opened = { h, unboot }
  vi.resetModules()
  const [{ AttentionScreen }, { RecipesScreen }] = await Promise.all([import('../screens/AttentionScreen'), import('../screens/RecipesScreen')])
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/attention" element={<AttentionScreen />} />
        <Route path="/recipes" element={<RecipesScreen />} />
        <Route path="*" element={null} />
      </Routes>
      <Probe />
    </MemoryRouter>,
  )
  return h
}

export const posts = (h: Harness) => h.calls().filter((c) => c.method === 'POST')

export function closeAttention(): void {
  if (!opened) return
  opened.h.restore()
  opened.unboot()
  opened = null
  localStorage.clear()
  vi.resetModules()
}
