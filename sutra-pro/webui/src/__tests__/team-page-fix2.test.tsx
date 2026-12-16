/** Wave 10 FIX2-TEAMPAGE, the team page: ONE tone for a team (D531-2), the open question from /api/needs-you too (TEAM-1-c), the address
 *  text under the tabs (TEAM-6), Asha's progress and the box's hint (TEAM-11), the phone dock's Plan and Chat buttons (TEAM-14) and the
 *  crumb above the title (HEAD-CRUMB). The served app is stubbed with the live harness: a URL not in a table is a failure. */
import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { routeFetch, type Harness } from '../test/liveHarness'
import { TEAM_NEIGHBOURS } from '../test/fixtures/teamNeighbours'

/** The tab strip's two reads (the run's groups and, once it is not running, its summary): an empty answer and a 404 for each. */
const DOC_READS = Object.fromEntries(Object.entries(TEAM_NEIGHBOURS).filter(([k]) => k.includes('artifacts/groups') || k.includes('summary.json') || k.includes('receipts.jsonl') || k.includes('graph.json')))

// The chat is replaced IN THIS TEST ONLY: it records what the team page hands it (the box's hint, the children under the thread).
vi.mock('../components/chat/LiveChat', () => ({
  LiveChat: (p: { sid?: string; placeholder?: string; children?: ReactNode }) => (
    <div data-testid="live-chat" data-sid={p.sid ?? ''} data-placeholder={p.placeholder ?? ''}>
      {p.children}
    </div>
  ),
}))

const SID = 'cs_27a6fc733411'
const dept = (over: Record<string, unknown> = {}) => ({
  id: 'web-design',
  name: 'sutra-pulse',
  purpose: '',
  node_status: 'idle',
  live_task_id: null,
  last_status: null,
  session_id: SID,
  functions: [],
  ...over,
})
const NEED = {
  message_id: 41,
  session_id: SID,
  kind: 'question',
  dept_id: 'web-design',
  dept_name: 'sutra-pulse',
  text: 'Which colours?\nOption 1: Warm\nOption 2: Cool',
  options: ['Warm', 'Cool'],
  asked_at: '2026-12-06T09:00:00Z',
  waiting_s: 5,
  stale: false,
}
const NO_SECTIONS = { version: 1, sections: [] }
const STATE = 'GET /api/state?dept=web-design&since=0'
const EMPTY_ARTS = { deliverables: [], records: [] }
const ASK = { kind: 'fact', msg: '7', questions: [{ question: 'Which colours?', options: [] }], label: 'a fact' }

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
  vi.resetModules()
})

interface Setup {
  dept?: Record<string, unknown>
  needs?: unknown[]
  state?: Record<string, unknown>
  sections?: unknown
  path?: string
  sidebar?: boolean
}

function Where(): null {
  const l = useLocation()
  ;(globalThis as { __where?: string }).__where = l.pathname + l.search
  return null
}
const where = (): string => (globalThis as { __where?: string }).__where ?? ''
const urls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)

/** The served team page (and, when asked, the real sidebar beside it) on a fresh module graph, so a fresh team list and sections store. */
async function mount(s: Setup = {}): Promise<void> {
  const d = dept(s.dept)
  h = routeFetch({
    'GET /api/departments': [d],
    'GET /api/departments/web-design': d,
    'GET /api/needs-you': s.needs ?? [],
    'GET /api/sections': s.sections ?? NO_SECTIONS,
    'GET /api/projects': [],
    [STATE]: { ...fixture, ...s.state },
    'GET /api/state?dept=web-design&since=1000000000': { ...fixture, ...s.state }, // a team being made: its quiet verdict (D621), the one read the dots, cards and graph share
    'GET /api/artifacts?dept=web-design': EMPTY_ARTS,
    ...DOC_READS,
  })
  vi.resetModules()
  const { TeamScreen } = await import('../screens/TeamScreen')
  const { Sidebar } = await import('../components/shell/Sidebar')
  render(
    <MemoryRouter initialEntries={[s.path ?? '/team/web-design']}>
      <Where />
      {s.sidebar && <Sidebar />}
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { level: 1 })
}

const headerDot = (): HTMLElement => {
  const dot = document.querySelector<HTMLElement>('.team-status .dot')
  if (!dot) throw new Error('the header has no dot')
  return dot
}
const sidebarDot = (): HTMLElement => {
  const dot = document.querySelector<HTMLElement>('.projrow .dot')
  if (!dot) throw new Error('the sidebar has no dot for the team')
  return dot
}

describe('D531-2: the header dot is the team\'s one tone, the sidebar\'s dot', () => {
  // every row: the department as /api/departments gives it, the open items, the run snapshot, and the dot BOTH places must draw. The
  // snapshot's own answer (the old header tone) is given where it differs: that was the bug.
  it.each([
    ['a running team whose run snapshot is waiting on an answer (the old header said "asking")', { node_status: 'running' }, [], { status: 'waiting', paused: ASK }, 'dot making'],
    ['a team waiting on the owner whose snapshot says running (the old header said "working")', { node_status: 'waiting_on_you' }, [], { status: 'running' }, 'dot needs'],
    ['a faulted team whose snapshot is ready (the old header said "done")', { node_status: 'fault' }, [], { status: 'waiting', outcome: 'Done' }, 'dot problem'],
    ['an idle team with an open item the snapshot does not hold', { node_status: 'idle' }, [NEED], { status: 'waiting' }, 'dot needs'],
    ['an idle team whose last run finished', { node_status: 'idle', last_status: 'done' }, [], { status: 'waiting' }, 'dot done'],
    ['a team that never ran', { node_status: 'idle' }, [], { status: 'waiting' }, 'dot idle'],
  ])('%s', async (_name, deptOver, needs, state, want) => {
    await mount({ dept: deptOver, needs, state, sidebar: true })
    await waitFor(() => expect(headerDot().className).toBe(want))
    await waitFor(() => expect(sidebarDot().className).toBe(want))
    expect(headerDot().className).toBe(sidebarDot().className)
    expect(headerDot()).toHaveAttribute('aria-label', sidebarDot().getAttribute('aria-label'))
  })
})

describe('TEAM-1-c: the open question comes from /api/needs-you too', () => {
  it('a question only the open items hold turns the pill to "Waiting for your answer" and Asha\'s line to "Has a question for you"', async () => {
    await mount({ needs: [NEED], state: { status: 'waiting', step: 1 } })
    expect(await screen.findByText('Waiting for your answer')).toBeInTheDocument()
    const asha = document.querySelector('.team-crew [data-who="asha"]')!
    expect(asha.getAttribute('aria-label')).toBe('Asha, Client Lead: Has a question for you')
    expect(urls()).toContain('GET /api/needs-you')
  })

  it('an approval there says "Waiting for your OK" and "Needs your OK"', async () => {
    await mount({ needs: [{ ...NEED, kind: 'approval', text: 'Send the email?' }], state: { status: 'waiting', step: 1 } })
    expect(await screen.findByText('Waiting for your OK')).toBeInTheDocument()
    expect(document.querySelector('.team-crew [data-who="asha"]')!.getAttribute('aria-label')).toBe('Asha, Client Lead: Needs your OK')
  })

  it('another team\'s open item is not this team\'s question', async () => {
    await mount({ needs: [{ ...NEED, dept_id: 'other-team' }], state: { status: 'waiting', step: 1 } })
    expect(await screen.findByText('Waiting for your message')).toBeInTheDocument()
  })

  it('with no open item the same page says "Waiting for your message"', async () => {
    await mount({ state: { status: 'waiting', step: 1 } })
    expect(await screen.findByText('Waiting for your message')).toBeInTheDocument()
    expect(document.querySelector('.team-crew [data-who="asha"]')!.getAttribute('aria-label')).toBe('Asha, Client Lead: Waiting for their turn')
  })
})

describe('TEAM-6: the address text under the tab strip', () => {
  it('says "your team, live" while the run goes on, and "how your project was made" once it is ready', async () => {
    await mount({ state: { status: 'running' } })
    const tabs = screen.getByRole('tablist', { name: 'What the team made' })
    expect(tabs.nextElementSibling).toHaveTextContent(/^your team, live$/)
    cleanup()
    h!.restore()
    await mount({ state: { status: 'waiting', step: 8, outcome: 'Done' } })
    expect(screen.getByRole('tablist', { name: 'What the team made' }).nextElementSibling).toHaveTextContent(/^how your project was made$/)
  })

  it('is not drawn on the Files tab', async () => {
    await mount({ state: { status: 'running' }, path: '/team/web-design?tab=files' })
    expect(screen.queryByText('your team, live')).not.toBeInTheDocument()
  })
})

describe('TEAM-11: Asha\'s chat shows the progress and a hint that follows the run', () => {
  it.each([
    ['working', { status: 'running', step: 6 }, [], 'Ask Asha anything, or tell the team a change…'],      // D698
    ['a question open', { status: 'waiting', step: 1 }, [NEED], 'Or type your answer here…'],
    ['ready', { status: 'waiting', step: 8, outcome: 'Done' }, [], 'Ask for a change…'],
    ['nothing under way', { status: 'waiting', step: 1 }, [], 'Write a message…'],
  ])('the hint when %s', async (_n, state, needs, hint) => {
    await mount({ state, needs, path: '/team/web-design?chat=1' })
    const chat = await screen.findByTestId('live-chat')
    expect(chat).toHaveAttribute('data-sid', SID)
    expect(chat).toHaveAttribute('data-placeholder', hint)
  })

  it('draws the sentence, how many parts are built and a track at the end of the thread', async () => {
    const parts = [
      { sec: 'a', name: 'Menu', doc: 'site', kind: 'writer', person: 'mira', st: 'done', fixing: false, fixes: 0, workflows: ['W-1'] },
      { sec: 'b', name: 'Hero copy', doc: 'site', kind: 'writer', person: 'mira', st: 'doing', fixing: false, fixes: 0, workflows: ['W-2'] },
    ]
    await mount({ state: { status: 'running', step: 6, studio: { parts, stream: [], done: 1, total: 2 } }, path: '/team/web-design?chat=1' })
    const chat = await screen.findByTestId('live-chat')
    const prog = within(chat).getByRole('status', { name: 'Where the run is' })
    expect(prog).toHaveTextContent('Building hero copy')
    expect(prog).toHaveTextContent('1 of 2 parts built')
    const bar = within(prog).getByRole('progressbar')
    expect(bar).toHaveAttribute('aria-valuenow', '50')
    expect(bar.querySelector('i')).toHaveStyle({ width: '50%' })
  })
})

describe('TEAM-14: the phone dock has a Plan button and a Chat button', () => {
  it('Plan shows the part count and opens and closes the plan', async () => {
    const parts = [
      { sec: 'a', name: 'Menu', doc: 'site', kind: 'writer', person: 'mira', st: 'done', fixing: false, fixes: 0, workflows: ['W-1'] },
      { sec: 'b', name: 'Hero copy', doc: 'site', kind: 'writer', person: 'mira', st: 'next', fixing: false, fixes: 0, workflows: ['W-2'] },
    ]
    await mount({ state: { status: 'running', step: 6, studio: { parts, stream: [], done: 1, total: 2 } } })
    const plan = screen.getByRole('button', { name: 'Plan 1/2', hidden: true })
    expect(plan).toHaveAttribute('aria-expanded', 'false')
    expect(plan).toHaveAttribute('aria-controls', 'team-plan')
    const section = document.getElementById('team-plan')!
    expect(section.className).toBe('team-plan')
    fireEvent.click(plan)
    expect(plan).toHaveAttribute('aria-expanded', 'true')
    expect(section.className).toBe('team-plan phone-open')
    fireEvent.click(plan)
    expect(section.className).toBe('team-plan')
  })

  it('Chat opens Asha\'s chat (?chat=1) and closes it again', async () => {
    await mount({ state: { status: 'running' } })
    const chat = screen.getByRole('button', { name: 'Chat', hidden: true })
    expect(chat).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(chat)
    expect(where()).toBe('/team/web-design?chat=1')
    expect(await screen.findByTestId('live-chat')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chat', hidden: true })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Chat', hidden: true }))
    expect(where()).toBe('/team/web-design')
  })

  it('Chat says it has a question and carries a pip while Asha has one', async () => {
    await mount({ needs: [NEED], state: { status: 'waiting', step: 1 } })
    const chat = await screen.findByRole('button', { name: 'Chat, 1 question', hidden: true })
    expect(chat.querySelector('.team-dock-pip')).not.toBeNull()
  })
})

describe('HEAD-CRUMB: the crumb above the title names the section and the team, never the title', () => {
  it('is "Clients / sutra-pulse" for a team filed in a section', async () => {
    await mount({ sections: { version: 1, sections: [{ id: 'sec_ab12cd', name: 'Clients', teams: ['web-design'], collapsed: false }] } })
    const crumb = await waitFor(() => {
      const c = document.querySelector('.team-crumb')
      if (!c) throw new Error('no crumb yet')
      return c
    })
    expect(crumb).toHaveTextContent(/^Clients \/ sutra-pulse$/)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Take the decisions for me')
  })

  it('is "All projects / sutra-pulse" for a team in no section', async () => {
    await mount()
    await waitFor(() => expect(document.querySelector('.team-crumb')).toHaveTextContent(/^All projects \/ sutra-pulse$/))
  })

  it('leaves out a part that reads the same as the title', async () => {
    await mount({ dept: { name: 'Take the decisions for me' } })
    await waitFor(() => expect(document.querySelector('.team-crumb')).toHaveTextContent(/^All projects$/))
  })
})
