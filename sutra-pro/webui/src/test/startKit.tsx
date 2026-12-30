/** The pages a request is written on (Start, New project, a project where nothing runs) over the live harness: the reads they make, by exact
 *  `METHOD /path?query` key, and every write kept. Nothing here starts a run. */
import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { bootServed, routeFetch } from './liveHarness'
import type { Harness, Json, RouteTable } from './liveHarness'
import { sessionWire } from './fixtures/chatWire'
import { SANDBOX_MAC } from './fixtures/sandbox'
import { dept } from './sidebarKit'
import { emptyBox, useKept } from '../lib/keptRequest'

export const START_TYPES = [
  { name: 'website', label: 'Website', form: 'site', pin: true },
  { name: 'report', label: 'Report', form: 'doc', pin: true },
]
export const engine = (over: Record<string, unknown> = {}, output = 'auto'): Json => ({ output_types: START_TYPES, effective: { output: 'auto', usd_budget: 20, ...over }, next_run: { output } }) as Json
export const PROJECTS = [dept('p1', 'Landing page'), dept('p2', 'Inbox agent')]
export const SECTIONS = { version: 2, sections: [{ id: 'sec_hr0001', name: 'People & HR', teams: ['p2'], collapsed: false, archived: false }], archived_teams: [] }
export const SETUP = 'GET /api/connectors/setup'
export const ROOM = 'GET /api/engine/sandbox'

export function startReads(over: RouteTable = {}): RouteTable {
  return {
    'GET /api/engine/settings': engine(),
    'GET /api/engine/settings?dept=p1': engine(),
    'GET /api/chats?own=true': [],
    'GET /api/chats/cs_org': sessionWire({ id: 'cs_org' }),
    'GET /api/chats/cs_org/messages?after=0&limit=200': { messages: [], next_after: 0 },
    'GET /api/sections': SECTIONS,
    'PUT /api/sections': ({ body }) => JSON.parse(String(body)) as Json,
    'GET /api/departments': PROJECTS,
    'GET /api/projects': [],
    'GET /api/needs-you': [],
    'GET /api/heads-up': [],
    'GET /api/limits': {},
    'GET /api/ops/welcome': { seen: true, facts: null },
    [SETUP]: { ready: true, providers: {} },
    [ROOM]: SANDBOX_MAC as unknown as Json,
    ...over,
  }
}

/** Where the page went, with what it was given. */
function Here(): JSX.Element {
  const l = useLocation()
  return <i data-testid="here">{`${l.pathname}${l.search}${l.state ? ` ${JSON.stringify(l.state)}` : ''}`}</i>
}
export const here = (): string => screen.getByTestId('here').textContent ?? ''

export interface Page {
  net: Harness
  writes: () => Array<[string, unknown]>
  /** Everything as it was, also the box that stays while the app is open. */
  close: () => void
}
/** `page` at `at`; every other address is an empty page. */
export function openPage(page: ReactElement, over: RouteTable = {}, at: string | { pathname: string; search?: string; state?: unknown } = '/'): Page {
  const unboot = bootServed()
  const net = routeFetch(startReads(over))
  const path = typeof at === 'string' ? at.split('?')[0] : at.pathname
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path={path} element={page} />
        <Route path="*" element={null} />
      </Routes>
      <Link to="/">New</Link>
      <Here />
    </MemoryRouter>,
  )
  return {
    net,
    writes: () => net.calls().filter((c) => c.method !== 'GET').map((c) => [`${c.method} ${c.url}`, c.body]),
    close: () => {
      net.restore()
      unboot()
      emptyBox('')
    },
  }
}

export const words = (): HTMLTextAreaElement => screen.getByRole('textbox', { name: 'What you want' })
export const say = (text: string): void => void fireEvent.change(words(), { target: { value: text } })
export const sendButton = (): HTMLElement => screen.getByRole('button', { name: 'Send to the team' })
export const picker = (): HTMLInputElement => document.querySelector('input[type="file"]') as HTMLInputElement
export const addFiles = (...files: File[]): void => void fireEvent.change(picker(), { target: { files } })
export const csv = (name = 'prices.csv'): File => new File(['a,b'], name, { type: 'text/csv' })
/** What waits in the box of a project: its words and the names of its files. */
export const inBox = (project: string): { text: string; files: string[] } => {
  const { result, unmount } = renderHook(() => [useKept(project, 'text', '')[0], useKept<File[] | null>(project, 'files', null)[0]] as const)
  unmount()
  return { text: result.current[0], files: (result.current[1] ?? []).map((f) => f.name) }
}
/** The base64 of csv()'s bytes. */
export const CSV_B64 = 'YSxi'
