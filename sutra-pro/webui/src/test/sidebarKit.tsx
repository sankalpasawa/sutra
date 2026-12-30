/** The sidebar in the served app, over the live harness: exact method and URL, and the body of every write kept. Nothing here starts a run. */
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { errorEnvelope, routeFetch } from './liveHarness'
import type { Harness, Json, RouteTable } from './liveHarness'

export const dept = (id: string, name: string, node_status = 'idle') => ({ id, name, purpose: '', node_status, live_task_id: null, last_status: null, session_id: null, project_id: null as string | null, functions: [] })
export const TEAMS = [dept('p1', 'Landing page'), dept('p2', 'Inbox agent'), dept('p3', 'Hiring plan')]
export const CLIENTS = 'sec_cl0001'
export const INTERNAL = 'sec_in0002'
export const sec = (id: string, name: string, teams: string[], extra: Record<string, unknown> = {}) => ({ id, name, teams, collapsed: false, archived: false, ...extra })
export const wire = (sections: object[], archived: string[] = []) => ({ version: 2, sections, archived_teams: archived })
/** Clients holds the Inbox agent, Internal is empty. */
export const START = wire([sec(CLIENTS, 'Clients', ['p2']), sec(INTERNAL, 'Internal', [])])

export interface Server {
  h: Harness
  rows: ReturnType<typeof dept>[]
  settled: () => Promise<void>
  puts: () => unknown[]
  writes: () => string[]
}

function Here(): JSX.Element {
  const l = useLocation()
  return <i data-testid="here">{l.pathname + l.search}</i>
}

export async function mountSidebar({ doc = START, rows = TEAMS, plans = [], at = '/', compact = false, ready = true, over = {} }: { doc?: object; rows?: ReturnType<typeof dept>[]; plans?: Json; at?: string; compact?: boolean; ready?: boolean; over?: RouteTable } = {}): Promise<Server> {
  let kept: object = JSON.parse(JSON.stringify(doc)) as object
  const server = { rows: rows.map((r) => ({ ...r })) }
  const h = routeFetch({
    'GET /api/departments': () => server.rows,
    // and one is read again before it is deleted
    ...Object.fromEntries(rows.map((r) => [`GET /api/departments/${r.id}`, r])),
    'GET /api/heads-up': [],
    'GET /api/needs-you': [],
    'GET /api/projects': plans,
    'GET /api/sections': () => kept,
    // a team at work is read once more on its own, for its progress
    ...Object.fromEntries(rows.filter((r) => r.node_status === 'running').map((r) => [`GET /api/state?dept=${r.id}&since=1000000000`, { status: 'running' }])),
    'PUT /api/sections': ({ body }) => (kept = JSON.parse(String(body)) as object),
    ...over,
  })
  vi.resetModules()
  const { Sidebar } = await import('../components/shell/Sidebar')
  const { sectionsStore } = await import('../hooks/useSections')
  render(
    <MemoryRouter initialEntries={[at]}>
      <Sidebar compact={compact} />
      <Here />
      <Routes>
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  )
  if (ready) await screen.findByText(server.rows[server.rows.length - 1]?.name ?? 'Your projects come here.')
  return {
    h,
    get rows() {
      return server.rows
    },
    set rows(next) {
      server.rows = next
    },
    settled: () => sectionsStore.settled(),
    puts: () => h.calls().filter((c) => c.method === 'PUT').map((c) => c.body),
    writes: () => h.calls().filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`),
  }
}
export const refuse = (status: number, message: string) => () => errorEnvelope(status, 'refused', message)
