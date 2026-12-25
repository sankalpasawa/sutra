import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AgentSession } from '../components/session/AgentSession'
import { IDLE_POLL_MS, POLL_MS } from '../hooks/useSessionFeed'
import type { TranscriptEvent, TranscriptMessage } from '../api/sessionFeed'
import { assistantText, engineCall, page, toolResult, toolUse } from '../test/sessionKit'

/** D891: the Terminal tab. xterm.js needs a real canvas, so it is stood in for only here, by an object that keeps what is written to it. */
const made = vi.hoisted(() => ({ cols: 80, resize: null as null | (() => void), terms: [] as { options: Record<string, unknown>; cols: number; shown: string; resets: number; writes: string[]; disposed: boolean; keys: (e: KeyboardEvent) => boolean }[] }))
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    options: Record<string, unknown>
    cols = made.cols
    shown = ''
    resets = 0
    writes: string[] = []
    disposed = false
    keys: (e: KeyboardEvent) => boolean = () => true
    buffer = { active: { viewportY: 0, baseY: 0 } }
    constructor(options: Record<string, unknown>) {
      this.options = options
      made.terms.push(this)
    }
    loadAddon(): void {}
    open(): void {}
    attachCustomKeyEventHandler(f: (e: KeyboardEvent) => boolean): void {
      this.keys = f
    }
    reset(): void {
      this.resets += 1
      this.shown = ''
    }
    write(s: string, done?: () => void): void {
      this.writes.push(s)
      this.shown += s
      done?.()
    }
    scrollToBottom(): void {}
    scrollToLine(): void {}
    dispose(): void {
      this.disposed = true
    }
  },
}))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class {
  fit(): void {
    for (const t of made.terms) t.cols = made.cols
  }
} }))

const SID = 'cs_w3'
const AGENT = { name: 'W-3', kind: 'step', run_id: 'r1', task_id: 't1' }
const LIVE = { call: 2, since: 1, step: 1, text: '', tool: 'Running make', tools: 1, session: 's2' }
let calls: string[] = []
let rows: TranscriptEvent[] = []
let live: typeof LIVE | null = null
let runLive = true
let messages: TranscriptMessage[] = []
let sessions: Record<number, TranscriptEvent[]> = {}

/** A server that holds an agent's rows and sessions and answers each read from them, by offset, as the real one does. */
function answer(url: string): unknown {
  const u = new URL(url, 'http://x')
  if (u.pathname !== `/api/chats/${SID}/transcript`) throw new Error(`unmatched request: ${url}`)
  const call = u.searchParams.get('call')
  const after = u.searchParams.get('after')
  const all = call === null ? rows : sessions[Number(call)]
  if (!all) return page({ session_id: SID, source: 'none', reason: 'file_missing', live: true })
  const events = after === null ? all : all.filter((e) => e.off >= Number(after))
  const next_after = all.length > 0 ? all[all.length - 1].end : 0
  if (call !== null) return page({ session_id: SID, agent: AGENT, events, next_after })
  return page({ session_id: SID, source: 'engine', agent: AGENT, events, next_after, live: live !== null, live_call: live, run_live: runLive, messages })
}

const row = (id: number, session: string | null): TranscriptEvent => engineCall(id, 'W-3', { raw: { tools: { cwd: 'out', session, calls: [] } } })
const bare = (s: string): string => s.replace(/\u001b\[\d+m/g, '').replace(/\d\d:\d\d:\d\d /g, '').replace(/^ {9}/gm, '').replace(/^(── Call \d+).*/gm, '$1')
const shown = (): string => bare(made.terms[made.terms.length - 1]?.shown ?? '')
const openTerminal = async (): Promise<void> => {
  fireEvent.click(await screen.findByRole('button', { name: 'Terminal' }))
  await screen.findByRole('toolbar', { name: 'Terminal' })
}
const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
  made.terms.length = 0
  made.cols = 80
  calls = []
  rows = [row(1, 's1')]
  live = null
  runLive = false
  messages = []
  sessions = { 1: [toolUse(0, 'a', 'Bash', { command: 'ls' }), toolResult(1, 'a', 'index.html')] }
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') !== 'GET') throw new Error(`not a read: ${url}`)
    calls.push(url)
    return { ok: true, status: 200, json: async () => answer(url) }
  }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the Terminal tab', () => {
  it('is a third tab: Conversation is still first and Raw is still there, and nothing of the terminal loads before it is opened', async () => {
    render(<AgentSession sessionId={SID} />)
    await screen.findByText('prompt of call 1')
    const tabs = screen.getByRole('group', { name: 'View' }).querySelectorAll('button')
    expect([...tabs].map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Conversation', 'true'], ['Raw', 'false'], ['Terminal', 'false']])
    expect(made.terms).toHaveLength(0)
    expect(calls.filter((c) => c.includes('call='))).toEqual([])
  })

  it('shows what a finished call did, from the session it kept, and takes no typing', async () => {
    render(<AgentSession sessionId={SID} />)
    await openTerminal()
    await waitFor(() => expect(shown()).toBe('── Call 1\n$ ls\n  index.html\n'))
    expect(calls).toContain(`/api/chats/${SID}/transcript?call=1&limit=200`)
    expect(made.terms[0].options.disableStdin).toBe(true)
    const tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true })
    expect(made.terms[0].keys(tab)).toBe(false)
    expect(tab.defaultPrevented).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Raw' }))
    expect(made.terms[0].disposed).toBe(true)
    expect(screen.getByRole('list', { name: 'Every event of the session' })).toBeInTheDocument()
  })

  it('shows a message that comes after the page was read, once, although the server sends it again', async () => {
    const m = (id: number, who: string, to: string): TranscriptMessage => ({ id, ts: null, who, to: [to], text: `message ${id}` })
    rows = [engineCall(1, 'W-3', { raw: { inputs: [['chat', '1 messages']] } })]
    messages = [m(1, 'priority', 'W-3')]
    runLive = true
    render(<AgentSession sessionId={SID} />)
    await openTerminal()
    await waitFor(() => expect(shown()).toContain('IN  AGENT Budget lead (Priority) → W-3\n  message 1\nreply of call 1\n'))
    messages = [...messages, m(2, 'W-3', 'coordination')]
    await pass(2 * IDLE_POLL_MS)
    await waitFor(() => expect(shown()).toBe('── Call 1\nIN  AGENT Budget lead (Priority) → W-3\n  message 1\nOUT W-3 → Scheduler (Coordination)\n  message 2\n'))
  })

  it('follows a running call and writes only what is new; its end and its row change nothing on the screen', async () => {
    live = LIVE
    runLive = true
    render(<AgentSession sessionId={SID} />)
    await openTerminal()
    await waitFor(() => expect(shown()).toContain('── Call 2'))
    sessions[2] = [toolUse(0, 'b', 'Bash', { command: 'make' })]
    await pass(POLL_MS + 50)
    await waitFor(() => expect(shown()).toMatch(/Call 2\n\$ make\n$/))
    expect(screen.getByText(/following live\. Now: Running make/)).toBeInTheDocument()
    const resets = made.terms[0].resets
    sessions[2] = [...sessions[2], toolResult(1, 'b', 'built'), assistantText(2, 'Done.')]
    await pass(POLL_MS + 50)
    await waitFor(() => expect(shown()).toMatch(/\$ make\n {2}built\nDone\.\n$/))
    const done = shown()
    live = null
    await pass(POLL_MS + 50)
    rows = [...rows, row(2, 's2')]
    await pass(IDLE_POLL_MS + POLL_MS)
    expect(shown()).toBe(done)
    expect(made.terms[0].resets).toBe(resets)
  })

  it('draws the text again for the width it gets, and copies it with no breaks of its own', async () => {
    vi.stubGlobal('ResizeObserver', class {
      constructor(f: () => void) {
        made.resize = f
      }
      observe(): void {}
      disconnect(): void {}
    })
    const said = 'one two three four five six seven eight nine ten eleven twelve'
    sessions = { 1: [assistantText(0, said)] }
    render(<AgentSession sessionId={SID} />)
    await openTerminal()
    await waitFor(() => expect(shown()).toContain(said))
    made.cols = 40
    act(() => made.resize?.())
    expect(shown()).toContain('one two three four five six\nseven eight nine ten eleven\ntwelve\n')
    expect(made.terms[0].shown.split(said.slice(0, 7))).toHaveLength(2)
    const copy = vi.fn(async (_: string) => undefined)
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: copy } }))
    fireEvent.click(screen.getByRole('button', { name: 'Copy all the terminal shows' }))
    await waitFor(() => expect(copy).toHaveBeenCalled())
    expect(copy.mock.calls[0][0]).toContain(said)
  })

  it('stays on the screen when the agent\'s first call ends and its row is not written yet', async () => {
    rows = []
    live = LIVE
    runLive = true
    sessions = { 2: [toolUse(0, 'b', 'Bash', { command: 'make' })] }
    render(<AgentSession sessionId={SID} />)
    await openTerminal()
    await waitFor(() => expect(shown()).toContain('$ make'))
    const before = shown()
    live = null
    await pass(POLL_MS * 2)
    expect(made.terms).toHaveLength(1)
    expect(made.terms[0].disposed).toBe(false)
    expect(shown()).toBe(before)
    fireEvent.click(screen.getByRole('button', { name: 'Conversation' }))
    expect(screen.getByText('The call has ended. Its record is not written yet.')).toBeInTheDocument()
  })

  it('keeps looking between two calls of a run that goes on, and stops when the run is over', async () => {
    runLive = true
    render(<AgentSession sessionId={SID} />)
    await openTerminal()
    await waitFor(() => expect(shown()).toContain('index.html'))
    live = LIVE
    sessions[2] = [toolUse(0, 'b', 'Bash', { command: 'retry' })]
    await pass(IDLE_POLL_MS + POLL_MS)
    await waitFor(() => expect(shown()).toContain('$ retry'))
    live = null
    runLive = false
    await pass(IDLE_POLL_MS * 2)
    const n = calls.length
    await pass(IDLE_POLL_MS * 3)
    expect(calls).toHaveLength(n)
  })
})
