import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { TEAM_NEIGHBOURS, docReads } from '../test/fixtures/teamNeighbours'
import { routeFetch, type Harness } from '../test/liveHarness'
import type { AuditRow } from '../api/project'
import { TeamScreen } from '../screens/TeamScreen'

vi.mock('../components/session/AgentSession', () => ({ AgentSession: () => <div data-testid="agent-session" /> }))
vi.mock('../components/chat/LiveChat', () => ({ LiveChat: (p: { children?: ReactNode }) => <div data-testid="live-chat">{p.children}</div> }))

const DEPT = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'running', session_id: 'cs_27a6fc733411', live_task_id: 'tsk_0123456789ab' }
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'
const FOLDER = 'GET /api/teams/web-design/folder'
const PRJ = 'prj_0000000a1b2c'
const READS = { ...TEAM_NEIGHBOURS, 'GET /api/departments/web-design': DEPT, [STATE]: fixture, [ARTS]: { deliverables: [], records: [] } }

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
  vi.unstubAllGlobals()
})

function Where(): null {
  const l = useLocation()
  ;(globalThis as { __where?: string }).__where = l.pathname + l.search
  return null
}
const where = (): string => (globalThis as { __where?: string }).__where ?? ''

function mount(path = '/team/web-design') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
        <Route path="/attention" element={<p>the attention page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}
const heading = () => screen.findByRole('heading', { level: 1, name: 'Take the decisions for me' })
async function openMenu(): Promise<HTMLElement> {
  await heading()
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  return screen.findByRole('menu', { name: 'More actions' })
}

describe('the team header: the live line', () => {
  it('says what the run is doing in one line, and opens "Decisions so far" from the newest plan that ran in the team', async () => {
    const audit: AuditRow[] = [
      { seq: 1, at: '2026-11-02T09:00:05', action: 'project.created', actor: 'owner', reason: '', decision: 'n/a' },
      { seq: 2, at: '2026-11-02T09:01:00', action: 'node.spawned', actor: 'conductor', reason: '', decision: 'n/a' },
      { seq: 3, at: '2026-11-02T09:02:00', action: 'project.paused', actor: 'owner', reason: '', decision: 'n/a' },
    ]
    h = routeFetch({
      ...READS,
      'GET /api/projects': [
        { id: 'prj_0000000a9999', status: 'done', caps: { plan: [{ ref: 'a1', dept: 'other-team' }] } },
        { id: PRJ, status: 'running', caps: { plan: [{ ref: 'a1', dept: 'web-design' }] } },
      ],
      [`GET /api/projects/${PRJ}`]: { project: { id: PRJ, status: 'running', caps: {} }, nodes: [], edges: [], caps: {}, spend: {}, approvals: [], cards: [], system_cards: [], questions: [], request: '', last_message_seq: 0 },
      [`GET /api/projects/${PRJ}/audit?after=0&limit=500`]: audit,
    })
    mount()
    await heading()
    // nothing about the decisions is read until the line is opened
    expect(h.calls().some((c) => c.url.startsWith('/api/projects'))).toBe(false)
    fireEvent.click(await screen.findByRole('button', { name: 'Reading your request' }))
    const feed = await screen.findByRole('region', { name: 'Decisions so far' })
    await waitFor(() => expect(within(feed).getAllByRole('listitem').map((r) => r.textContent)).toEqual(['09:02YYou · The project was paused', '09:00YYou · The project was started']))
  })

  it('says so when no plan has run in the team', async () => {
    h = routeFetch({ ...READS, 'GET /api/projects': [{ id: PRJ, status: 'done', caps: { plan: [{ ref: 'a1', dept: 'other-team' }] } }] })
    mount()
    await heading()
    fireEvent.click(await screen.findByRole('button', { name: 'Reading your request' }))
    expect(await screen.findByText('No plan has run in this project yet, so nothing has changed it.')).toBeInTheDocument()
  })

  it('says so when the decisions could not be read', async () => {
    h = routeFetch({ ...READS, 'GET /api/projects': () => new Response(JSON.stringify({ error: { code: 'boom', message: 'boom' } }), { status: 500, headers: { 'Content-Type': 'application/json' } }) })
    mount()
    await heading()
    fireEvent.click(await screen.findByRole('button', { name: 'Reading your request' }))
    expect(await screen.findByText('What changed could not be read. Try again.')).toBeInTheDocument()
  })
})

describe('the team header: the bell and the chat button', () => {
  it('the bell carries the shared attention count and goes to Attention', async () => {
    h = routeFetch({ ...READS, 'GET /api/needs-you': [{ message_id: 1, session_id: 's', kind: 'question', dept_id: 'web-design', text: 'a?' }, { message_id: 2, session_id: 's', kind: 'question', dept_id: 'other', text: 'b?' }] })
    mount()
    await heading()
    const bell = await screen.findByRole('button', { name: 'Attention, 2 waiting' })
    expect(within(bell).getByRole('img', { name: '2 waiting' })).toHaveTextContent('2')
    fireEvent.click(bell)
    expect(where()).toBe('/attention')
  })

  it('"Chat with Asha" carries Asha\'s face', async () => {
    h = routeFetch(READS)
    mount()
    await heading()
    expect(screen.getByRole('button', { name: 'Chat with Asha' }).querySelector('.tav[data-who="asha"]')).not.toBeNull()
  })
})

describe('the team header menu', () => {
  it('Download all files is one link to the archive of the current run, with the download attribute, once the run lists files', async () => {
    h = routeFetch({ ...READS, [ARTS]: { deliverables: [{ name: 'site', label: 'The site', form: 'page', file: 'site/index.html', version: 1 }], records: [{}] } })
    mount()
    const menu = await openMenu()
    const link = await waitFor(() => {
      const a = within(menu).getByRole('menuitem', { name: 'Download all files' })
      expect(a.tagName).toBe('A')
      return a
    })
    expect(link).toHaveAttribute('href', '/api/teams/web-design/archive')
    expect(link).toHaveAttribute('download')
    expect(link.textContent).toContain('One zip of 2 files')
  })

  it('a saved run is downloaded as that run: ?run= goes into the link', async () => {
    h = routeFetch({
      ...READS,
      ...docReads('web-design', 'j2-20261101-100000-aaaa'),
      'GET /api/state?dept=web-design&since=0&run=j2-20261101-100000-aaaa': { ...fixture, saved: 'j2-20261101-100000-aaaa' },
      'GET /api/artifacts?dept=web-design&run=j2-20261101-100000-aaaa': { deliverables: [{ name: 'site', label: 'The site', form: 'page', file: 'site/index.html', version: 1 }], records: [] },
    })
    mount('/team/web-design?run=j2-20261101-100000-aaaa')
    const menu = await openMenu()
    const link = await waitFor(() => {
      const a = within(menu).getByRole('menuitem', { name: 'Download all files' })
      expect(a.tagName).toBe('A')
      return a
    })
    expect(link).toHaveAttribute('href', '/api/teams/web-design/archive?run=j2-20261101-100000-aaaa')
  })

  it('Download all files is off, saying why, while the run lists nothing', async () => {
    h = routeFetch(READS)
    mount()
    const menu = await openMenu()
    const item = within(menu).getByRole('menuitem', { name: 'Download all files' })
    expect(item).toBeDisabled()
    expect(item.textContent).toContain('Nothing made yet')
  })

  it('Copy folder path puts the team folder, written ~/..., on the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    h = routeFetch({ ...READS, [FOLDER]: { path: '~/Documents/sutra-pulse' } })
    mount()
    const menu = await openMenu()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Copy folder path' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('~/Documents/sutra-pulse'))
    expect(await screen.findByText('Copied ~/Documents/sutra-pulse')).toBeInTheDocument()
  })

  it('when the browser refuses the clipboard, the folder is said in words instead', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error('no')) } })
    h = routeFetch({ ...READS, [FOLDER]: { path: '~/Documents/sutra-pulse' } })
    mount()
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Copy folder path' }))
    expect(await screen.findByText('Could not copy. The folder is ~/Documents/sutra-pulse')).toBeInTheDocument()
  })

  it('Start over names what it throws away, from the plan\'s own parts', async () => {
    const parts = [
      { sec: 'a', name: 'One', person: 'mira', st: 'done', doc: '', kind: 'writer', workflows: ['W-1'], fixes: [], fixing: false },
      { sec: 'b', name: 'Two', person: 'mira', st: 'done', doc: '', kind: 'writer', workflows: ['W-2'], fixes: [], fixing: false },
      { sec: 'c', name: 'Three', person: 'dev', st: 'next', doc: '', kind: 'writer', workflows: ['W-3'], fixes: [], fixing: false },
    ]
    h = routeFetch({ ...READS, [STATE]: { ...fixture, studio: { ...fixture.studio, parts, total: 3, done: 2 } } })
    mount()
    const menu = await openMenu()
    expect(within(menu).getByRole('menuitem', { name: 'Start over' })).toHaveAccessibleDescription('Throws away the 2 built parts')
  })

  it('Start over counts the built parts that are not a clean finish too: it throws them away all the same (review of 0.17.4)', async () => {
    const part = (sec: string, o: Record<string, unknown>) => ({ sec, name: sec, person: 'mira', st: 'done', doc: '', kind: 'writer', workflows: ['W-1'], fixes: 0, fixing: false, ...o })
    const parts = [part('a', { checks_failed: true, settled: false }), part('b', { awaiting_real_run: true, settled: false }), part('c', { st: 'next', settled: false })]
    h = routeFetch({ ...READS, [STATE]: { ...fixture, studio: { ...fixture.studio, parts, total: 3, done: 0 } } })
    mount()
    const menu = await openMenu()
    expect(within(menu).getByRole('menuitem', { name: 'Start over' })).toHaveAccessibleDescription('Throws away the 2 built parts')
  })

  it('Start over with nothing finished says so', async () => {
    h = routeFetch(READS)
    mount()
    const menu = await openMenu()
    expect(within(menu).getByRole('menuitem', { name: 'Start over' })).toHaveAccessibleDescription('Nothing built yet')
  })
})
