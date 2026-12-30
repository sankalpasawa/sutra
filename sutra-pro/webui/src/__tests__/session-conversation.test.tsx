import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'

import layoutCss from '../styles/layout.css?raw'
import sessionCss from '../styles/session.css?raw'
import engineEvents from './fixtures/session/engine-calls.events.json'
import { AgentSession } from '../components/session/AgentSession'
import { footerText, otherCount } from '../components/session/ConversationView'
import { buildConversation } from '../components/session/sessionModel'
import type { SessionEvent } from '../components/session/sessionModel'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { GOLDEN, GOLDEN_SID, assistantText, engineCall, event, page, tailUrl, thinking, toolResult, toolUse, userPrompt } from '../test/sessionKit'

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  h?.restore()
  h = null
  // no React key / act / prop warning in any render
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  expect(said).toEqual([])
})

const mount = (el: ReactElement = <AgentSession sessionId={GOLDEN_SID} />) => render(el)
const serve = (events = GOLDEN.events, over = {}) => {
  h = routeFetch({ [tailUrl(GOLDEN_SID)]: { ...GOLDEN, events, ...over } })
  return h
}
const turnsEls = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[data-turn]'))

describe('the golden Claude page in conversation mode', () => {
  it('draws every turn once, oldest first (each turn is found by its own text)', async () => {
    serve()
    const { container } = mount()
    await screen.findByText('Fix the login page and keep FIXTURE_NOTE intact.')
    const turns = turnsEls(container)
    // the bookkeeping before the prompt, then the prompt's turn
    expect(turns).toHaveLength(2)
    expect(turns[0]).toHaveTextContent('1 other record (see Raw)')
    expect(turns[0].querySelector('.as-user')).toBeNull()
    const second = turns[1]
    expect(within(second).getAllByText('Fix the login page and keep FIXTURE_NOTE intact.')).toHaveLength(1)
    expect(within(second).getAllByText('I will read the page first.')).toHaveLength(1)
    expect(within(second).getAllByText('A side task finished.')).toHaveLength(1)
    // order inside the turn: prompt, reply, tools, stop hook, the subagent's line
    const text = second.textContent ?? ''
    const at = (s: string): number => text.indexOf(s)
    expect(at('Fix the login page')).toBeLessThan(at('I will read the page first.'))
    expect(at('I will read the page first.')).toBeLessThan(at('Bash'))
    expect(at('Bash')).toBeLessThan(at('Edit'))
    expect(at('Edit')).toBeLessThan(at('Stop hook ran'))
    expect(at('Stop hook ran')).toBeLessThan(at('A side task finished.'))
  })

  it('fetches the one exact tail URL and nothing else', async () => {
    const harness = serve()
    mount()
    await screen.findByText('I will read the page first.')
    expect(harness.calls()).toEqual([{ method: 'GET', url: '/api/chats/cs_00000000000a/transcript?limit=100' }])
    expect(harness.unmatched()).toEqual([])
  })

  it('a finished session is read once and never polled again', async () => {
    const harness = serve() // the golden page is not live
    vi.useFakeTimers()
    mount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByText('I will read the page first.')).toBeInTheDocument() // the one read has landed, so a poll timer would now be pending
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(harness.calls()).toEqual([{ method: 'GET', url: '/api/chats/cs_00000000000a/transcript?limit=100' }])
    expect(harness.unmatched()).toEqual([])
  })

  it('shows the subagent group, the muted hook line, the thinking row and the counted unknown records', async () => {
    serve()
    const { container } = mount()
    await screen.findByText('A side task finished.')
    expect(container.querySelector('.as-subagent .as-sub-tag')).toHaveTextContent('Subagent')
    expect(container.querySelector('.as-subagent')).toHaveTextContent('A side task finished.')
    expect(screen.getByText('Stop hook ran')).toBeInTheDocument()
    // thinking kept no text: one row that says so, and it is not a button
    const row = container.querySelector('[data-kind="thinking"]') as HTMLElement
    expect(row).toHaveTextContent('Thought for 1 s')
    expect(row).toHaveTextContent("(the model's thinking was not kept)")
    expect(row.querySelector('button')).toBeNull()
    // attachment + future-thing + unparsed + last-prompt + custom-title are counted, not drawn
    expect(screen.getByText('5 other records (see Raw)')).toBeInTheDocument()
    expect(container).not.toHaveTextContent('a record type this reader has never seen')
  })

  it('an unreadable record is a visible quiet row at its own position, not only a count', async () => {
    const reason = 'this record is longer than the reader can hold, so it is not shown'
    serve([
      userPrompt(0, 'Read the big file.'),
      event(1, { type: 'assistant', uuid: 'a1', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'Before the gap.' }] } }),
      event(2, { type: 'unreadable', reason }, { ts: null }),
      event(3, { type: 'assistant', uuid: 'a2', message: { id: 'm2', role: 'assistant', content: [{ type: 'text', text: 'After the gap.' }] } }),
    ])
    const { container } = mount()
    await screen.findByText('After the gap.')
    const row = screen.getByText('A record could not be read')
    expect(row).toHaveAttribute('title', reason)
    // at its position: between the two replies, and not counted as an "other record"
    const text = container.textContent ?? ''
    expect(text.indexOf('Before the gap.')).toBeLessThan(text.indexOf('A record could not be read'))
    expect(text.indexOf('A record could not be read')).toBeLessThan(text.indexOf('After the gap.'))
    expect(container).not.toHaveTextContent('other record')
  })

  it("the turn footer is the last usage per message, never summed twice, and the header carries the recorded cost only", async () => {
    serve(GOLDEN.events, { meta: { ...GOLDEN.meta, started_at: '2026-12-01T10:00:00.000Z', last_at: '2026-12-01T10:00:12.000Z', usd: 0.4321 } })
    const { container } = mount()
    await screen.findByText('I will read the page first.')
    // msg-0001 is three records (10/5, 10/9, 10/30): 30 out counts once; msg-0002 12/40; the subagent's msg-0003 3/4
    expect(container.querySelectorAll('.as-foot')).toHaveLength(1)
    expect(container.querySelector('.as-foot')).toHaveTextContent('Worked for 9.0 s · 25 in · 74 out')
    const meta = container.querySelector('.as-meta') as HTMLElement
    expect(meta).toHaveTextContent('in 25 / out 74 tokens')
    expect(meta).toHaveTextContent('$0.43')
    expect(meta).toHaveTextContent('12 s')
  })

  it('header: name, state chip, mode switch and the close button, in focus order', async () => {
    serve()
    const onClose = vi.fn()
    const { container } = mount(<AgentSession sessionId={GOLDEN_SID} onClose={onClose} />)
    await screen.findByText('I will read the page first.')
    const header = container.querySelector('.as-header') as HTMLElement
    expect(within(header).getByText('Claude session')).toBeInTheDocument()
    expect(within(header).getByText('Done')).toBeInTheDocument()
    const buttons = within(header).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)
    expect(buttons).toEqual(['Conversation', 'Raw', 'Terminal', 'Open in Claude Code: copy the command that resumes this session', 'Close the session'])
    fireEvent.click(within(header).getByLabelText('Close the session'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Open in Claude Code copies the exact resume command (only when the chat recorded it)', async () => {
    serve()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    mount()
    await screen.findByText('I will read the page first.')
    fireEvent.click(screen.getByRole('button', { name: /Open in Claude Code/ }))
    expect(writeText).toHaveBeenCalledWith('cd /work/x && claude --resume u-0001')
    cleanup()
    h?.restore()
    serve(GOLDEN.events, { resume: null })
    mount()
    await screen.findByText('I will read the page first.')
    expect(screen.queryByRole('button', { name: /Open in Claude Code/ })).toBeNull()
  })

  it('the copied command quotes a folder with a space, a quote, a semicolon and a command substitution, so pasting it runs only `cd` and `claude`', async () => {
    const cwd = "/work/my dir; rm -rf ~ \"$(whoami)\" it's"
    serve(GOLDEN.events, { resume: { cwd, session_id: 'u-0001' } })
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    mount()
    await screen.findByText('I will read the page first.')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Open in Claude Code/ }))
    })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith("cd '/work/my dir; rm -rf ~ \"$(whoami)\" it'\\''s' && claude --resume u-0001")
  })
})

describe('tool cards and thinking', () => {
  const run = [
    userPrompt(0, 'Run it'),
    thinking(1, 'I should list the folder first.'),
    toolUse(2, 'toolu_a', 'Bash', { command: 'ls /work/x' }),
    toolResult(3, 'toolu_a', 'content text', { toolUseResult: { stdout: 'file-one\nfile-two', stderr: 'warning: slow disk', interrupted: false } }),
    toolUse(4, 'toolu_b', 'Bash', { command: 'false' }),
    toolResult(5, 'toolu_b', 'boom', {}, true),
  ]

  it('every tool card and thinking row starts collapsed, and a click opens it (aria-expanded)', async () => {
    serve(run)
    const { container } = mount()
    await screen.findByText('Run it')
    const heads = Array.from(container.querySelectorAll<HTMLButtonElement>('.as-head'))
    expect(heads).toHaveLength(3) // thinking + two Bash cards
    for (const head of heads) expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(container).not.toHaveTextContent('file-one')
    expect(container).not.toHaveTextContent('I should list the folder first.')
    fireEvent.click(heads[1])
    expect(heads[1]).toHaveAttribute('aria-expanded', 'true')
    expect(container).toHaveTextContent('file-one')
    fireEvent.click(heads[0])
    expect(container).toHaveTextContent('I should list the folder first.')
    fireEvent.click(heads[1])
    expect(heads[1]).toHaveAttribute('aria-expanded', 'false')
    expect(container).not.toHaveTextContent('file-one')
  })

  it('a card shows its kind badge, tool name, one-line argument, status and duration', async () => {
    serve(run)
    const { container } = mount()
    await screen.findByText('Run it')
    const card = container.querySelector('.as-tool') as HTMLElement
    expect(card).toHaveClass('as-kind-run')
    expect(card.querySelector('.as-badge svg')).not.toBeNull()
    expect(card.querySelector('.as-tool-name')).toHaveTextContent('Bash')
    expect(card.querySelector('.as-tool-sum')).toHaveTextContent('ls /work/x')
    expect(card.querySelector('.as-tool-sum')).toHaveAttribute('title', 'ls /work/x')
    expect(card.querySelector('.as-status')).toHaveTextContent('Done')
    expect(card.querySelector('.as-dur')).toHaveTextContent('1.0 s')
  })

  it('an open Bash card shows `$ command`, stdout and, in a second block, stderr', async () => {
    serve(run)
    const { container } = mount()
    await screen.findByText('Run it')
    fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.as-head')[1])
    const out = container.querySelector('[data-out="stdout"]') as HTMLElement
    expect(out).toHaveTextContent('$ ls /work/x')
    expect(out.textContent).toBe('$ ls /work/x\nfile-one\nfile-two')
    const err = container.querySelector('[data-out="stderr"]') as HTMLElement
    expect(err).toHaveTextContent('warning: slow disk')
    expect(err).not.toBe(out)
  })

  it('a failed tool is tinted, says Failed, and shows its error text', async () => {
    serve(run)
    const { container } = mount()
    await screen.findByText('Run it')
    const failed = container.querySelectorAll<HTMLElement>('.as-tool')[1]
    expect(failed).toHaveClass('as-tool-failed')
    expect(failed.querySelector('.as-status')).toHaveTextContent('Failed')
    expect(container.querySelectorAll('.as-tool-failed')).toHaveLength(1)
    fireEvent.click(failed.querySelector('.as-head') as HTMLElement)
    expect(failed.querySelector('.as-out-error')).toHaveTextContent('boom')
  })

  it('an Edit card shows the change as removed and added lines with their numbers', async () => {
    serve()
    const { container } = mount()
    await screen.findByText('I will read the page first.')
    const edit = Array.from(container.querySelectorAll<HTMLElement>('.as-tool')).find((c) => c.querySelector('.as-tool-name')?.textContent === 'Edit') as HTMLElement
    fireEvent.click(edit.querySelector('.as-head') as HTMLElement)
    const del = edit.querySelector('[data-diff="del"]') as HTMLElement
    const add = edit.querySelector('[data-diff="add"]') as HTMLElement
    expect(del).toHaveTextContent('1')
    expect(del.querySelector('.as-diff-text')).toHaveTextContent('a')
    expect(add.querySelector('.as-diff-text')).toHaveTextContent('b')
    expect(edit.querySelector('.as-diff')).toHaveAttribute('aria-label', 'Changes to /work/x/login.py: 1 added, 1 removed')
    // the Bash card of the same page has no change section
    const bash = Array.from(container.querySelectorAll<HTMLElement>('.as-tool')).find((c) => c.querySelector('.as-tool-name')?.textContent === 'Bash') as HTMLElement
    fireEvent.click(bash.querySelector('.as-head') as HTMLElement)
    expect(bash.querySelector('.as-diff')).toBeNull()
  })

  it('a result whose call is on an earlier page is a collapsed card of its own, never dropped', async () => {
    serve([userPrompt(0, 'Hi'), toolResult(1, 'toolu_gone', 'late output')])
    const { container } = mount()
    await screen.findByText('Hi')
    const orphan = container.querySelector('.as-orphan') as HTMLElement
    expect(orphan).toHaveTextContent('Result of call toolu_gone (the call is in an earlier page)')
    expect(orphan.querySelector('.as-head')).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(orphan.querySelector('.as-head') as HTMLElement)
    expect(orphan).toHaveTextContent('late output')
  })

  it('thinking that kept its text opens to it', async () => {
    serve(run)
    const { container } = mount()
    await screen.findByText('Run it')
    const row = container.querySelector('[data-kind="thinking"]') as HTMLElement
    expect(row).toHaveTextContent('Thought for 4 s')
    fireEvent.click(row.querySelector('button') as HTMLElement)
    expect(row).toHaveTextContent('I should list the folder first.')
  })

  it('an assistant text with no words is not drawn (no hollow bubble)', async () => {
    serve([userPrompt(0, 'Say nothing'), assistantText(1, '   '), assistantText(2, 'Done now')])
    const { container } = mount()
    await screen.findByText('Done now')
    expect(container.querySelectorAll('.as-assistant')).toHaveLength(1)
  })

  it('a blank text block beside a real one in the same reply draws only the real one', async () => {
    serve([
      userPrompt(0, 'Two blocks'),
      event(1, { type: 'assistant', uuid: 'a1', message: { id: 'm1', role: 'assistant', model: 'm-1', content: [{ type: 'text', text: '  ' }, { type: 'text', text: 'The real words' }] } }),
    ])
    const { container } = mount()
    await screen.findByText('The real words')
    expect(container.querySelectorAll('.as-assistant .as-text')).toHaveLength(1)
  })

  it('a long prompt is clamped to 8 lines behind Show more, and Show less folds it again', async () => {
    serve([userPrompt(0, `${'long line of a prompt '.repeat(30)}end`)])
    const { container } = mount()
    await screen.findByText(/long line of a prompt/)
    const body = container.querySelector('.as-bubble [data-clamped="true"]') as HTMLElement
    expect(body).toHaveClass('clamp-8')
    expect(body).not.toHaveClass('clamp-5')
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(container.querySelector('.as-bubble [data-clamped="false"]')).not.toHaveClass('clamp-8')
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(container.querySelector('.as-bubble [data-clamped="true"]')).toHaveClass('clamp-8')
  })

  it('a prompt of 7 lines shows whole, with no Show more (it fits in 8)', async () => {
    const seven = Array.from({ length: 7 }, (_, i) => `line ${i + 1}`).join('\n')
    serve([userPrompt(0, seven)])
    const { container } = mount()
    await screen.findByText(/line 1/)
    expect(container.querySelector('.as-bubble [data-clamped="false"]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it("the 8-line clamp has its CSS rule in the shared layout sheet (a class with no rule would clamp nothing)", () => {
    const at = layoutCss.search(/^\.clamp-8 \{/m)
    expect(at).toBeGreaterThanOrEqual(0)
    const rule = layoutCss.slice(at, layoutCss.indexOf('}', at))
    expect(rule).toContain('-webkit-line-clamp: 8')
    expect(rule).toContain('overflow: hidden')
    expect(rule).toContain('display: -webkit-box')
  })

  it('the subagent task prompt, which is not the owner\'s prompt, keeps its 5-line clamp', async () => {
    serve([
      userPrompt(0, 'Go'),
      event(1, { type: 'user', uuid: 'su1', isSidechain: true, message: { role: 'user', content: `${'task text for the subagent '.repeat(20)}end` } }),
    ])
    const { container } = mount()
    await screen.findByText(/task text for the subagent/)
    expect(container.querySelector('.as-user-text-entry [data-clamped="true"]')).toHaveClass('clamp-5')
  })
})

describe('the live row', () => {
  it('shows three animated dots and Running while the session is live, and nothing when it is not', async () => {
    serve(GOLDEN.events, { live: true })
    const { container } = mount()
    await screen.findByText('I will read the page first.')
    const live = container.querySelector('.as-live') as HTMLElement
    expect(live).toHaveAttribute('role', 'status')
    expect(live).toHaveTextContent('Running')
    expect(live.querySelectorAll('.as-dots span')).toHaveLength(3)
    expect(container.querySelector('.as-header .as-state-running')).toHaveTextContent('Running')
    cleanup()
    h?.restore()
    serve()
    const again = mount()
    await screen.findByText('I will read the page first.')
    expect(again.container.querySelector('.as-live')).toBeNull()
  })
})

describe('the engine source', () => {
  const engine = engineEvents as unknown as SessionEvent[]
  const ENGINE_SID = 'cs_e'
  const serveEngine = (extra: Record<string, unknown> = {}) => {
    h = routeFetch({ [tailUrl(ENGINE_SID)]: page({ session_id: ENGINE_SID, source: 'engine', events: engine as never, ...extra }) })
    return h
  }

  it('each call is a system prompt (collapsed), the prompt, the reply, tool cards and a meta footer', async () => {
    serveEngine()
    const { container } = mount(<AgentSession sessionId={ENGINE_SID} />)
    await screen.findByText('What does the client want?')
    const first = turnsEls(container)[0]
    expect(first).toHaveTextContent('System prompt')
    expect(first.querySelector('.as-sysprompt .as-head')).toHaveAttribute('aria-expanded', 'false')
    expect(first).not.toHaveTextContent('You are Asha.')
    expect(first).toHaveTextContent('A landing page.')
    expect(first.querySelector('.as-foot')).toHaveTextContent('model-x · prov-x · 3.5 s · 800 in / 120 out · $0.01')
    // ok:true / false / null: Done, Failed, Not logged (never assumed)
    expect(Array.from(first.querySelectorAll('.as-status')).map((s) => s.textContent)).toEqual(['Done', 'Failed', 'Not logged'])
    fireEvent.click(first.querySelector('.as-sysprompt .as-head') as HTMLElement)
    expect(first).toHaveTextContent('You are Asha.')
    fireEvent.click(first.querySelector('.as-tool .as-head') as HTMLElement)
    expect(first).toHaveTextContent('Output is not kept for engine calls')
    // the tool card of a call that kept a session: no "not kept" note, and the turn's drill card is beside it
    const second = turnsEls(container)[1]
    fireEvent.click(second.querySelector('.as-tool .as-head') as HTMLElement)
    expect(second).not.toHaveTextContent('Output is not kept for engine calls')
    expect(second).toHaveTextContent("The output is in this call's full Claude session, below")
    expect(within(second).getAllByRole('button', { name: 'Open the full Claude session' })).toHaveLength(1)
    expect(within(first).queryByRole('button', { name: 'Open the full Claude session' })).toBeNull()
  })

  it('a call with a Claude session behind it offers it, and reads that call with ?call=', async () => {
    const calls = { 'GET /api/chats/cs_e/transcript?call=12&limit=100': page({ session_id: ENGINE_SID, events: [userPrompt(0, 'Inside the call'), assistantText(1, 'Inner reply')] }) }
    h = routeFetch({ [tailUrl(ENGINE_SID)]: page({ session_id: ENGINE_SID, source: 'engine', events: engine as never }), ...calls })
    mount(<AgentSession sessionId={ENGINE_SID} />)
    await screen.findByText('Check it')
    expect(screen.getAllByRole('button', { name: 'Open the full Claude session' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Open the full Claude session' }))
    await screen.findByText('Inner reply')
    expect(h.calls().map((c) => c.url)).toContain('/api/chats/cs_e/transcript?call=12&limit=100')
  })

  it('the in-flight reply of a live engine call is shown above the Running row', async () => {
    serveEngine({ live: true, live_call: { call: 13, since: 1, step: 1, text: 'Drafting the hero section', tool: '', tools: 0 } })
    mount(<AgentSession sessionId={ENGINE_SID} />)
    await screen.findByText('Drafting the hero section')
    expect(document.querySelector('.as-live-row')).toHaveTextContent('Running')
  })

  describe('the time of a call (the server sends a real ISO stamp, or null)', () => {
    const clockOf = (iso: string): string => {
      const d = new Date(iso)
      return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':')
    }
    const turnTimes = (c: HTMLElement): string[] => Array.from(c.querySelectorAll('.as-time')).map((n) => n.textContent ?? '')

    it('every turn shows its clock and the header says when the session started and how long it ran', async () => {
      const rows = [engineCall(1, 'W-3'), engineCall(2, 'W-3', { t: '10:00:07' })]
      h = routeFetch({
        [tailUrl(ENGINE_SID)]: page({
          session_id: ENGINE_SID,
          source: 'engine',
          events: rows,
          meta: { model: 'model-x', version: null, cwd: null, started_at: '2026-12-01T10:00:01.000Z', last_at: '2026-12-01T10:00:07.000Z', usd: null },
        }),
      })
      const { container } = mount(<AgentSession sessionId={ENGINE_SID} />)
      await screen.findByText('prompt of call 2')
      expect(turnTimes(container)).toEqual([clockOf('2026-12-01T10:00:01.000Z'), clockOf('2026-12-01T10:00:07.000Z')])
      const meta = container.querySelector('.as-meta') as HTMLElement
      expect(meta.textContent).toMatch(/^Started .+ · 6\.0 s/)
      expect(meta).not.toHaveTextContent('unknown')
    })

    it('a call with no time says so, in the header and on the turn, never "Started " and nothing after it', async () => {
      h = routeFetch({
        [tailUrl(ENGINE_SID)]: page({
          session_id: ENGINE_SID,
          source: 'engine',
          events: [engineCall(1, 'W-3', { ts: null }), engineCall(2, 'W-3', { ts: null })],
          meta: { model: 'model-x', version: null, cwd: null, started_at: null, last_at: null, usd: null },
        }),
      })
      const { container } = mount(<AgentSession sessionId={ENGINE_SID} />)
      await screen.findByText('prompt of call 2')
      expect(turnTimes(container)).toEqual(['time unknown', 'time unknown'])
      const meta = (container.querySelector('.as-meta') as HTMLElement).textContent ?? ''
      expect(meta.split(' · ')[0]).toBe('Start time unknown')
      expect(meta).not.toMatch(/Started\s*(·|$)/)
    })

    it("a stamp that is not a date (the engine's bare HH:MM:SS) is shown as unknown too, not as a blank", async () => {
      h = routeFetch({
        [tailUrl(ENGINE_SID)]: page({
          session_id: ENGINE_SID,
          source: 'engine',
          events: [engineCall(1, 'W-3', { ts: '10:00:01' })],
          meta: { model: null, version: null, cwd: null, started_at: '10:00:01', last_at: '10:00:07', usd: null },
        }),
      })
      const { container } = mount(<AgentSession sessionId={ENGINE_SID} />)
      await screen.findByText('prompt of call 1')
      expect(turnTimes(container)).toEqual(['time unknown'])
      expect((container.querySelector('.as-meta') as HTMLElement).textContent?.split(' · ')[0]).toBe('Start time unknown')
    })
  })

  it('footer and other-record words come from pure helpers', () => {
    const turns = buildConversation(GOLDEN.events as never, 'claude', 'ended')
    expect(footerText(turns[0])).toBe('')
    expect(otherCount(turns[0])).toBe(1)
  })
})

describe('what is shown when there is nothing to show (never a blank panel)', () => {
  it('source none: the server reason, as a sentence', async () => {
    h = routeFetch({ [tailUrl('cs_n')]: page({ session_id: 'cs_n', source: 'none', reason: 'no_turn_yet' }) })
    const { container } = mount(<AgentSession sessionId="cs_n" />)
    await screen.findByText('This chat has not started a Claude session yet.')
    expect(container.querySelector('.as-scroll')).not.toBeEmptyDOMElement()
  })

  it('a chat that does not run on Claude says so', async () => {
    h = routeFetch({ [tailUrl('cs_n')]: page({ session_id: 'cs_n', source: 'none', reason: 'not_claude' }) })
    mount(<AgentSession sessionId="cs_n" />)
    await screen.findByText('This chat does not run on Claude, so there is no Claude session to show.')
  })

  it('an error says the server\'s words and offers Try again, which reads again', async () => {
    let n = 0
    h = routeFetch({
      [tailUrl('cs_x')]: () => {
        n += 1
        return n === 1 ? new Response(JSON.stringify({ error: { code: 'internal', message: 'The disk is busy.' } }), { status: 500, headers: { 'Content-Type': 'application/json' } }) : page({ session_id: 'cs_x', events: [userPrompt(0, 'Back again')] })
      },
    })
    mount(<AgentSession sessionId="cs_x" />)
    await screen.findByText('The disk is busy.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('Back again')
    expect(h.calls().map((c) => c.url)).toEqual(['/api/chats/cs_x/transcript?limit=100', '/api/chats/cs_x/transcript?limit=100'])
  })

  it('while it loads: skeleton rows with role=status; while it finds the session: its own words', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    h = routeFetch({
      'GET /api/graph/nodes/n1': async () => {
        await gate
        return { session: { id: 'cs_n1' } }
      },
      [tailUrl('cs_n1')]: async () => {
        await gate
        return page({ session_id: 'cs_n1', events: [userPrompt(0, 'Loaded')] })
      },
    })
    mount(<AgentSession nodeId="n1" />)
    expect(screen.getByRole('status')).toHaveTextContent('Finding the session...')
    release()
    await screen.findByText('Loaded')
    expect(h.calls().map((c) => c.url)).toEqual(['/api/graph/nodes/n1', '/api/chats/cs_n1/transcript?limit=100'])
  })

  it('a node with no chat says so; an agent that has not started says so', async () => {
    h = routeFetch({ 'GET /api/graph/nodes/n2': { session: null } })
    mount(<AgentSession nodeId="n2" />)
    await screen.findByText('This node has no chat yet.')
    cleanup()
    h.restore()
    h = routeFetch({ 'GET /api/teams/web/agents': [] })
    mount(<AgentSession deptId="web" agent="identity" />)
    await screen.findByText('That agent has not started yet.')
  })

  it('an agent target reads that agent\'s session, newest page', async () => {
    h = routeFetch({
      'GET /api/teams/web/agents?run=run-1': [{ agent: 'identity', label: 'Identity', kind: 'function', title: 'Identity', session_id: 'cs_i', node_id: 'n', run_id: 'run-1', task_id: null, state: 'done', live: false, status: 'active', own: null, effective: { model: 'sonnet' }, usage: { calls: 1, usd: 0.1, tokens_in: 1, tokens_out: 1, by_purpose: {} }, last_at: null }],
      [tailUrl('cs_i')]: page({ session_id: 'cs_i', events: [userPrompt(0, 'Agent prompt')] }),
    })
    const { container } = mount(<AgentSession deptId="web" agent="identity" runId="run-1" />)
    await screen.findByText('Agent prompt')
    expect(container.querySelector('.as-name')).toHaveTextContent('Chief of Staff')
    expect(container.querySelector('.as-chip')?.textContent).toBe('sonnet')
    expect(container.querySelector('.as-face svg')).not.toBeNull()
  })

  it('a failed agent says Failed in the header', async () => {
    h = routeFetch({
      'GET /api/teams/web/agents?run=run-1': [{ agent: 'audit', label: 'Audit', kind: 'function', title: 'Audit', session_id: 'cs_a', node_id: 'n', run_id: 'run-1', task_id: null, state: 'failed', live: false, status: 'active', own: null, effective: {}, usage: { calls: 0, usd: 0, tokens_in: 0, tokens_out: 0, by_purpose: {} }, last_at: null }],
      [tailUrl('cs_a')]: page({ session_id: 'cs_a', events: [userPrompt(0, 'Checked')] }),
    })
    const { container } = mount(<AgentSession deptId="web" agent="audit" runId="run-1" />)
    await screen.findByText('Checked')
    expect(container.querySelector('.as-header .as-state-failed')).toHaveTextContent('Failed')
  })
})

describe('earlier events', () => {
  it('Load 100 earlier events is an explicit button that reads before= and prepends', async () => {
    const tail = [userPrompt(5, 'Newest prompt')]
    const earlier = [userPrompt(2, 'Older prompt')]
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: page({ events: tail, prev_before: 500, next_after: 600 }),
      [`GET /api/chats/${GOLDEN_SID}/transcript?before=500&limit=100`]: page({ events: earlier, prev_before: null }),
    })
    const { container } = mount()
    await screen.findByText('Newest prompt')
    fireEvent.click(screen.getByRole('button', { name: 'Load 100 earlier events' }))
    await screen.findByText('Older prompt')
    expect(screen.queryByRole('button', { name: 'Load 100 earlier events' })).toBeNull()
    const order = turnsEls(container).map((t) => t.textContent)
    expect(order[0]).toContain('Older prompt')
    expect(order[1]).toContain('Newest prompt')
  })
})

describe('layout contract (alignment)', () => {
  it('the variant is a class on the root: column, panel, inline', async () => {
    for (const variant of ['column', 'panel', 'inline'] as const) {
      h = routeFetch({ [tailUrl(GOLDEN_SID)]: { ...GOLDEN } })
      const { container, unmount } = render(<AgentSession sessionId={GOLDEN_SID} variant={variant} />)
      await screen.findByText('I will read the page first.')
      expect(container.querySelector('.agent-session')).toHaveClass(`as-${variant}`)
      unmount()
      h.restore()
    }
    h = null
  })

  it('every row (header, thinking, tool card, system prompt, live) is one .as-row grid', async () => {
    serve(
      [userPrompt(0, 'Go'), thinking(1, 'thought'), toolUse(2, 't1', 'Read', { file_path: '/a/b.txt' }), toolResult(3, 't1', 'x')],
      { live: true },
    )
    const { container } = mount()
    await screen.findByText('Go')
    const heads = container.querySelectorAll('.as-head')
    expect(heads.length).toBe(2)
    for (const head of Array.from(heads)) expect(head).toHaveClass('as-row')
    expect(container.querySelector('.as-header-row')).toHaveClass('as-row')
    expect(container.querySelector('.as-live-row')).toHaveClass('as-row')
    // a tool card's first child is the fixed badge box, its last the right-hand column
    const card = container.querySelector('.as-tool .as-head') as HTMLElement
    expect(card.children[0]).toHaveClass('as-badge')
    expect(card.children[2]).toHaveClass('as-end')
  })

  it('the stylesheet holds the 20px | 1fr | auto grid, min-width:0 on children, and the control height', () => {
    // a rule starts at the beginning of a line (the file's header comment quotes .as-row too)
    const rule = (sel: string): string => {
      const at = sessionCss.search(new RegExp(`^${sel.replace(/[.*>]/g, '\\$&')} \\{`, 'm'))
      expect(at, `${sel} is in session.css`).toBeGreaterThanOrEqual(0)
      return sessionCss.slice(at, sessionCss.indexOf('}', at))
    }
    const row = rule('.as-row')
    expect(row).toContain('display: grid')
    expect(row).toContain('grid-template-columns: 20px minmax(0, 1fr) auto')
    expect(row).toContain('column-gap: 8px')
    expect(row).toContain('align-items: center')
    expect(row).toContain('line-height: 20px')
    expect(rule('.as-row > *')).toContain('min-width: 0')
    expect(rule('.as-btn,\n.cp-btn')).toContain('height: var(--control-h-sm)')
    expect(rule('.as-main')).toContain('white-space: nowrap')
    expect(rule('.as-main')).toContain('text-overflow: ellipsis')
    // tokens only: no hex colour anywhere in the sheet
    expect(sessionCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  })
})

describe('waiting for a result', () => {
  const waiting = [userPrompt(0, 'Wait'), toolUse(1, 'toolu_w', 'Bash', { command: 'sleep 9' })]

  it('in a live session a call with no result yet is Running with a spinner and says there is no output yet', async () => {
    serve(waiting, { live: true })
    const { container } = mount()
    await screen.findByText('Wait')
    const card = container.querySelector('.as-tool') as HTMLElement
    expect(card.querySelector('.as-status')).toHaveTextContent('Running')
    expect(card.querySelector('.as-spin')).not.toBeNull()
    expect(card).toHaveAttribute('data-status', 'running')
    fireEvent.click(card.querySelector('.as-head') as HTMLElement)
    await waitFor(() => expect(card).toHaveTextContent('No output yet.'))
  })

  it('in a session that is not live the same call is Interrupted: no spinner, no pulsing dots, no Running anywhere', async () => {
    serve(waiting, { live: false })
    const { container } = mount()
    await screen.findByText('Wait')
    const card = container.querySelector('.as-tool') as HTMLElement
    expect(card).toHaveAttribute('data-status', 'interrupted')
    expect(card.querySelector('.as-status')).toHaveTextContent('Interrupted')
    expect(card.querySelector('.as-spin')).toBeNull()
    expect(container.querySelector('.as-dots')).toBeNull()
    expect(container.querySelector('.as-live')).toBeNull()
    expect(container).not.toHaveTextContent('Running')
    fireEvent.click(card.querySelector('.as-head') as HTMLElement)
    expect(card).toHaveTextContent('No output was recorded.')
    expect(card).not.toHaveTextContent('No output yet.')
  })

  it('Interrupted is neutral: the stylesheet gives it no colour of its own', () => {
    expect(sessionCss).not.toMatch(/\.as-status-interrupted\s*\{/)
  })

  it('a session that was live and then stops turns its spinner into Interrupted on the final read', async () => {
    let n = 0
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: page({ live: true, events: waiting, next_after: 200 }),
      [`GET /api/chats/${GOLDEN_SID}/transcript?after=200&limit=100`]: () => {
        n += 1
        return page({ live: false, events: [], next_after: 200 })
      },
    })
    vi.useFakeTimers()
    const { container } = mount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByText('Wait')).toBeInTheDocument()
    expect((container.querySelector('.as-tool') as HTMLElement).getAttribute('data-status')).toBe('running')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(n).toBe(1)
    expect((container.querySelector('.as-tool') as HTMLElement).getAttribute('data-status')).toBe('interrupted')
    expect(container.querySelector('.as-spin')).toBeNull()
  })

  describe('on the golden page (every call there has its result), with one more call that no result answers', () => {
    const lastOff = Math.max(...GOLDEN.events.map((e) => e.end ?? 0)) / 100
    const extra = toolUse(Math.ceil(lastOff) + 1, 'toolu_tail', 'Bash', { command: 'sleep 99' })
    const statusesOf = (c: HTMLElement): string[] => Array.from(c.querySelectorAll('.as-tool')).map((n) => n.getAttribute('data-status') ?? '')

    it('not live: the finished calls stay Done / Failed and only the unanswered one is Interrupted', async () => {
      serve([...GOLDEN.events, extra], { live: false })
      const { container } = mount()
      await screen.findByText('I will read the page first.')
      const statuses = statusesOf(container)
      expect(statuses.length).toBeGreaterThanOrEqual(3)
      expect(statuses.filter((x) => x === 'interrupted')).toHaveLength(1)
      expect(statuses[statuses.length - 1]).toBe('interrupted')
      expect(statuses.filter((x) => x === 'running')).toEqual([])
      expect(container.querySelectorAll('.as-spin')).toHaveLength(0)
    })

    it('live: the same page keeps the spinner on exactly that one call', async () => {
      serve([...GOLDEN.events, extra], { live: true })
      const { container } = mount()
      await screen.findByText('I will read the page first.')
      const statuses = statusesOf(container)
      expect(statuses.filter((x) => x === 'running')).toHaveLength(1)
      expect(statuses[statuses.length - 1]).toBe('running')
      expect(statuses.filter((x) => x === 'interrupted')).toEqual([])
      expect(container.querySelectorAll('.as-spin')).toHaveLength(1)
    })

    it('the page with no extra call: no card is Running or Interrupted, live or not', async () => {
      serve(GOLDEN.events, { live: false })
      const { container } = mount()
      await screen.findByText('I will read the page first.')
      expect(statusesOf(container).every((x) => x === 'done' || x === 'failed')).toBe(true)
    })
  })

  it('a call that has its result is Done in a session that is not live', async () => {
    serve([userPrompt(0, 'Wait'), toolUse(1, 'toolu_w', 'Bash', { command: 'true' }), toolResult(2, 'toolu_w', 'ok')], { live: false })
    const { container } = mount()
    await screen.findByText('Wait')
    expect(container.querySelector('.as-tool')).toHaveAttribute('data-status', 'done')
  })
})
