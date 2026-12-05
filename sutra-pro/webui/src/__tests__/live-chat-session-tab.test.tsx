/** The chat column's "Session" view: the Claude session of THIS chat (conversation + raw) in place of the thread, the composer hidden
 *  while it is open, the column's live seq handed to the view as `refreshKey`, and "Open wide" opening the agent panel.
 *  <LiveChat> is mounted on the served path with a fetch table by EXACT url (method + path + query); every URL is a GET. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

import { LiveChat } from '../components/chat/LiveChat'
import { sessionWire } from '../test/fixtures/chatWire'
import { GOLDEN, tailUrl } from '../test/sessionKit'

const COMPOSER = /^(Message|Note to) /
const TEAM = 'cs_team'
const FN = 'cs_fn'
let h: Harness

const asSession = (sid: string) => ({ ...GOLDEN, session_id: sid })
const AFTER = (sid: string) => `GET /api/chats/${sid}/transcript?after=${GOLDEN.next_after}&limit=100`

function table(sid: string, kind: 'department' | 'function'): RouteTable {
  return {
    [`GET /api/chats/${sid}`]: sessionWire({ id: sid, kind, node_id: kind === 'function' ? 'writer' : 'web-design', title: kind === 'function' ? 'Writer' : 'Web Design', run_id: kind === 'function' ? 'run-1' : null }),
    [`GET /api/chats/${sid}/messages?after=0&limit=200`]: { messages: [], next_after: 0 },
    [tailUrl(sid)]: asSession(sid),
    [AFTER(sid)]: { ...asSession(sid), events: [], next_after: GOLDEN.next_after },
    // an open agent panel reads its own row again (no row of this session in the list: the snapshot stays)
    ...(kind === 'function' ? { 'GET /api/teams/web-design/agents?run=run-1': [] } : {}),
  }
}

async function mount(sid: string, kind: 'department' | 'function' = 'department'): Promise<void> {
  h = routeFetch(table(sid, kind))
  render(
    <MemoryRouter>
      <LiveChat sid={sid} variant="team" who="Sutra" deptId="web-design" />
    </MemoryRouter>,
  )
  await waitFor(() => expect(h.calls().map((c) => c.url)).toContain(`/api/chats/${sid}/messages?after=0&limit=200`))
  await screen.findByRole('complementary')
  await screen.findByLabelText(COMPOSER)
}

const transcriptCalls = (): string[] => h.calls().filter((c) => c.url.includes('/transcript')).map((c) => `${c.method} ${c.url}`)

afterEach(() => {
  h?.restore()
  expect(h?.unmatched() ?? []).toEqual([])
})

describe('the Session button', () => {
  it('fetches the transcript tail of THIS chat, shows the conversation, and hides the composer while it is open', async () => {
    await mount(TEAM)
    expect(transcriptCalls()).toEqual([]) // nothing is read until the reader asks
    fireEvent.click(screen.getByRole('button', { name: 'Session' }))
    await screen.findByText('I will read the page first.')
    expect(transcriptCalls()).toEqual([tailUrl(TEAM)])
    expect(tailUrl(TEAM)).toBe('GET /api/chats/cs_team/transcript?limit=100')
    expect(screen.queryByLabelText(COMPOSER)).toBeNull()
    expect(screen.getByRole('button', { name: 'Session' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('closing the Session view brings the composer back', async () => {
    await mount(TEAM)
    fireEvent.click(screen.getByRole('button', { name: 'Session' }))
    await screen.findByText('I will read the page first.')
    fireEvent.click(screen.getByRole('button', { name: 'Session' }))
    expect(await screen.findByLabelText(COMPOSER)).toBeInTheDocument()
    expect(screen.queryByText('I will read the page first.')).toBeNull()
  })

  it('a team chat has no agent row, so there is no "Open wide" there', async () => {
    await mount(TEAM)
    fireEvent.click(screen.getByRole('button', { name: 'Session' }))
    await screen.findByText('I will read the page first.')
    expect(screen.queryByRole('button', { name: 'Open wide' })).toBeNull()
  })
})

describe('the column feeds its live seq to the view', () => {
  it('a new live state triggers an immediate ?after=<next_after>&limit=100 read', async () => {
    await mount(TEAM)
    fireEvent.click(screen.getByRole('button', { name: 'Session' }))
    await screen.findByText('I will read the page first.')
    expect(transcriptCalls()).toEqual([tailUrl(TEAM)])

    act(() =>
      h.emit('chat.live', {
        v: 1,
        conversation_id: TEAM,
        generation_id: 'gen-1',
        message_id: 5,
        attempt: 1,
        seq: 1,
        ts: '2026-12-05T10:00:00.000Z',
        type: 'turn.accepted',
        payload: { attempt_no: 1 },
      }),
    )
    await waitFor(() => expect(transcriptCalls()).toEqual([tailUrl(TEAM), AFTER(TEAM)]))
    expect(AFTER(TEAM)).toBe('GET /api/chats/cs_team/transcript?after=34922&limit=100')
  })
})

describe('Open wide (an agent chat)', () => {
  it('opens the agent panel; Esc closes it and focus goes back to the button', async () => {
    await mount(FN, 'function')
    fireEvent.click(screen.getByRole('button', { name: 'Session' }))
    await screen.findByText('I will read the page first.')
    const wide = screen.getByRole('button', { name: 'Open wide' })
    wide.focus()
    fireEvent.click(wide)
    const dialog = await screen.findByRole('dialog', { name: 'Writer session' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(wide)
  })
})
