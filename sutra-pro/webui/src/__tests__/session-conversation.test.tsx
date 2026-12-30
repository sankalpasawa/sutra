import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import sessionCss from '../styles/session.css?raw'
import { AgentSession } from '../components/session/AgentSession'
import { clock } from '../lib/when'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { GOLDEN, GOLDEN_SID, assistantText, event, page, tailUrl, thinking, toolResult, toolUse, userPrompt } from '../test/sessionKit'

/** The conversation of a session: who said what, with their face and the time, and a line in words for each thing that was done. */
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
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  expect(said).toEqual([])
})

const mount = (over: Partial<Parameters<typeof AgentSession>[0]> = {}) => render(<AgentSession sessionId={GOLDEN_SID} {...over} />)
const serve = (events = GOLDEN.events, over = {}) => {
  h = routeFetch({ [tailUrl(GOLDEN_SID)]: { ...GOLDEN, events, ...over } })
  return h
}
const talk = (): HTMLElement => screen.getByRole('region', { name: 'Conversation' })
/** The turns of the talk by name, without their times. */
const names = (): string[] => within(talk()).getAllByRole('region').map((s) => (s.getAttribute('aria-label') ?? '').replace(/, \d\d:\d\d$/, ''))
const turnWith = (text: string): HTMLElement => within(talk()).getAllByRole('region').find((s) => s.textContent?.includes(text)) as HTMLElement
/** One thing that was done: the line, and what it opens to. */
const deed = (name: RegExp): HTMLElement => within(talk()).getByRole('button', { name })
const opened = (name: RegExp): HTMLElement => {
  const line = deed(name)
  expect(line).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(line)
  expect(line).toHaveAttribute('aria-expanded', 'true')
  return document.getElementById(line.getAttribute('aria-controls') as string) as HTMLElement
}
const stateOf = (line: HTMLElement): string => line.closest('[data-state]')?.getAttribute('data-state') ?? ''

describe('a session of Claude', () => {
  it('is the turns of its people, oldest first, each with a name and a time', async () => {
    serve()
    mount()
    await screen.findByText('Fix the login page and keep FIXTURE_NOTE intact.')
    expect(names()).toEqual(['You', 'Claude', 'A helper of Claude'])
    const first = turnWith('Fix the login page')
    expect(within(first).getByText(clock('2026-12-01T10:00:01.000Z'))).toBeInTheDocument()
    expect(turnWith('I will read the page first.')).toHaveAccessibleName(/^Claude, \d\d:\d\d$/)
    expect(turnWith('A side task finished.')).toHaveAccessibleName(/^A helper of Claude/)
    // what was done stands in its order under the words before it
    const did = turnWith('I will read the page first.').textContent ?? ''
    const order = ['I will read the page first.', 'Ran ', 'Changed login.py', 'Stop hook ran'].map((s) => did.indexOf(s))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('counts what is no part of a talk once, and never draws it', async () => {
    serve()
    mount()
    await screen.findByText('A side task finished.')
    expect(within(talk()).getAllByText(/other records? stands? in Raw lines/).map((n) => n.textContent)).toEqual(['6 other records stand in Raw lines.'])
    expect(talk()).not.toHaveTextContent('a record type this reader has never seen')
  })

  it('reads the newest page once, and a session that is over is never read again', async () => {
    const harness = serve()
    vi.useFakeTimers()
    mount()
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
    expect(screen.getByText('I will read the page first.')).toBeInTheDocument()
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)))
    expect(harness.calls()).toEqual([{ method: 'GET', url: '/api/chats/cs_00000000000a/transcript?limit=100' }])
    expect(harness.unmatched()).toEqual([])
  })

  it('a record that could not be read is a quiet line at its place, not only a number', async () => {
    const reason = 'this record is longer than the reader can hold, so it is not shown'
    serve([userPrompt(0, 'Read the big file.'), assistantText(1, 'Before the gap.'), event(2, { type: 'unreadable', reason }, { ts: null }), assistantText(3, 'After the gap.')])
    mount()
    await screen.findByText('After the gap.')
    expect(screen.getByText('A record could not be read.')).toHaveAttribute('title', reason)
    const text = talk().textContent ?? ''
    expect(text.indexOf('Before the gap.')).toBeLessThan(text.indexOf('A record could not be read'))
    expect(text.indexOf('A record could not be read')).toBeLessThan(text.indexOf('After the gap.'))
    expect(talk()).not.toHaveTextContent('other record')
  })

  it('each answer is counted once, and the head has the recorded cost only', async () => {
    serve(GOLDEN.events, { meta: { ...GOLDEN.meta, started_at: '2026-12-01T10:00:00.000Z', last_at: '2026-12-01T10:00:12.000Z', usd: 0.4321 } })
    mount()
    await screen.findByText('I will read the page first.')
    // the first answer is three records (10/5, 10/9, 10/30) and counts once with 30; then 12/40; the helper's 3/4
    expect(within(turnWith('I will read the page first.')).getByText(/^\d\d:\d\d$/)).toHaveAttribute('title', expect.stringContaining('9.0 s, 25 tokens read, 74 written'))
    expect(screen.getByRole('banner')).toHaveTextContent(/since .+, 12 s, 25 tokens read, 74 written, \$0\.43$/)
  })

  it('the head says whose it is and how it stands; the three looks and what can be done stand under it', async () => {
    serve()
    const onClose = vi.fn()
    mount({ onClose })
    await screen.findByText('I will read the page first.')
    const head = screen.getByRole('banner')
    expect(within(head).getByText('Claude')).toBeInTheDocument()
    expect(within(head).getByText('Done')).toBeInTheDocument()
    expect(within(screen.getByRole('radiogroup', { name: 'How to show it' })).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['Conversation', 'Raw lines', 'Terminal'])
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute('href', `/api/chats/${GOLDEN_SID}/transcript?format=jsonl`)
    fireEvent.click(within(head).getByRole('button', { name: 'Close the session' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('copy and Open in Claude Code', () => {
  const writeText = vi.fn()
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  })

  it('Copy takes the conversation as it is shown: who, when, the words, and what was done', async () => {
    serve([userPrompt(0, 'Run it'), assistantText(1, 'I look first.'), toolUse(2, 'a', 'Bash', { command: 'ls' }), toolResult(3, 'a', 'one')])
    mount()
    await screen.findByText('I look first.')
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByText('The conversation is copied.')).toBeInTheDocument()
    const at = clock('2026-12-01T10:00:00.000Z')
    expect(writeText.mock.calls).toEqual([[`You, ${at}\nRun it\n\nClaude, ${at}\nI look first.\n- Ran ls, 1.0 s`]])
  })

  it('Open in Claude Code copies the exact command, and is not there when the chat recorded none', async () => {
    serve()
    mount()
    await screen.findByText('I will read the page first.')
    fireEvent.click(screen.getByRole('button', { name: 'Open in Claude Code' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('cd /work/x && claude --resume u-0001'))
    cleanup()
    h?.restore()
    serve(GOLDEN.events, { resume: null })
    mount()
    await screen.findByText('I will read the page first.')
    expect(screen.queryByRole('button', { name: 'Open in Claude Code' })).toBeNull()
  })

  it('a folder with a space, a quote and a command in its name is quoted, so that pasting runs only `cd` and `claude`', async () => {
    serve(GOLDEN.events, { resume: { cwd: "/work/my dir; rm -rf ~ \"$(whoami)\" it's", session_id: 'u-0001' } })
    mount()
    await screen.findByText('I will read the page first.')
    fireEvent.click(screen.getByRole('button', { name: 'Open in Claude Code' }))
    await waitFor(() => expect(writeText.mock.calls).toEqual([["cd '/work/my dir; rm -rf ~ \"$(whoami)\" it'\\''s' && claude --resume u-0001"]]))
  })
})

describe('what was done', () => {
  const run = [
    userPrompt(0, 'Run it'),
    thinking(1, 'I should list the folder first.'),
    toolUse(2, 'toolu_a', 'Bash', { command: 'ls /work/x' }),
    toolResult(3, 'toolu_a', 'content text', { toolUseResult: { stdout: 'file-one\nfile-two', stderr: 'warning: slow disk', interrupted: false } }),
    toolUse(4, 'toolu_b', 'Bash', { command: 'false' }),
    toolResult(5, 'toolu_b', 'boom', {}, true),
  ]
  const show = async (events = run, over = {}): Promise<void> => {
    serve(events, over)
    mount()
    await screen.findByText(events === GOLDEN.events ? 'I will read the page first.' : 'Run it')
  }

  it('is a closed line each, which opens to what it asked for and what came back', async () => {
    await show()
    expect(talk()).not.toHaveTextContent('file-one')
    const inside = opened(/^Ran ls \/work\/x/)
    expect(inside.querySelector('[data-out="stdout"]')?.textContent).toBe('$ ls /work/x\nfile-one\nfile-two')
    expect(inside.querySelector('[data-out="stderr"]')?.textContent).toBe('warning: slow disk')
    fireEvent.click(deed(/^Ran ls \/work\/x/))
    expect(talk()).not.toHaveTextContent('file-one')
  })

  it('one that failed says so on its line, and opens to why', async () => {
    await show()
    expect(deed(/^Ran false/)).toHaveAccessibleName('Ran false failed')
    expect(opened(/^Ran false/)).toHaveTextContent('boom')
  })

  it('a change shows the lines that went and the lines that came', async () => {
    await show(GOLDEN.events)
    const change = within(opened(/^Changed login\.py/)).getByRole('group', { name: '/work/x/login.py: 1 lines written, 1 taken out' })
    expect(Array.from(change.children).map((l) => `${l.className} ${l.getAttribute('data-n')} ${l.textContent}`)).toEqual(['del 1 Taken out: a', 'add 1 New: b'])
  })

  it('a new file is its lines with their numbers, none of them marked', async () => {
    await show([userPrompt(0, 'Run it'), toolUse(1, 'w', 'Write', { file_path: '/work/x/rules.ts', content: 'one\ntwo\n' }), toolResult(2, 'w', 'ok')])
    expect(deed(/^Wrote rules\.ts/)).toHaveAccessibleName('Wrote rules.ts 2 lines')
    const file = within(opened(/^Wrote rules\.ts/)).getByRole('group')
    expect(Array.from(file.children).map((l) => `${l.className}|${l.getAttribute('data-n')}|${l.textContent}`)).toEqual(['|1|one', '|2|two'])
  })

  it('what came back for something on an earlier page is a line of its own, never dropped', async () => {
    await show([userPrompt(0, 'Run it'), toolResult(1, 'toolu_gone', 'late output')])
    expect(opened(/^What came back for something that it did before/)).toHaveTextContent('late output')
  })

  it('a thought opens to its words where they were kept; where not, it says so and does not open', async () => {
    await show()
    expect(opened(/^Thought for 4 s/)).toHaveTextContent('I should list the folder first.')
    cleanup()
    h?.restore()
    await show(GOLDEN.events)
    expect(screen.getByText('Thought for 1 s').closest('p')).toHaveTextContent('what it thought was not kept')
    expect(within(talk()).queryByRole('button', { name: /^Thought/ })).toBeNull()
  })

  it('an answer with no words is no turn', async () => {
    await show([userPrompt(0, 'Run it'), assistantText(1, '   '), assistantText(2, 'Done now')])
    expect(names()).toEqual(['You', 'Claude'])
  })

  it('a long text is shown to its 8th line until it is asked for whole', async () => {
    await show([userPrompt(0, `Run it\n${'long line of a prompt '.repeat(30)}end`)]).catch(() => undefined)
    const whole = await screen.findByRole('button', { name: 'Show more' })
    expect(talk().querySelector('.clamp-8')).not.toBeNull()
    fireEvent.click(whole)
    expect(talk().querySelector('.clamp-8')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(talk().querySelector('.clamp-8')).not.toBeNull()
  })
})

describe('while it goes on', () => {
  const waiting = [userPrompt(0, 'Wait'), toolUse(1, 'toolu_w', 'Bash', { command: 'sleep 9' })]

  it('the head says Running, and the last line who is at work; nothing of it stands under a session that is over', async () => {
    serve(GOLDEN.events, { live: true })
    mount()
    await screen.findByText('I will read the page first.')
    expect(within(talk()).getByRole('status')).toHaveTextContent('Claude is at work')
    expect(within(screen.getByRole('banner')).getByText('Running')).toBeInTheDocument()
    cleanup()
    h?.restore()
    serve()
    mount()
    await screen.findByText('I will read the page first.')
    expect(screen.queryByText(/is at work/)).toBeNull()
  })

  it('what is not finished is said as going on: "Running sleep 9, now"', async () => {
    serve(waiting, { live: true })
    mount()
    await screen.findByText('Wait')
    expect(deed(/sleep 9/)).toHaveAccessibleName('Running sleep 9 now')
    expect(opened(/sleep 9/)).toHaveTextContent('Nothing has come back yet.')
  })

  it('in a session that is over the same call did not finish', async () => {
    serve(waiting, { live: false })
    mount()
    await screen.findByText('Wait')
    expect(deed(/sleep 9/)).toHaveAccessibleName('Ran sleep 9 did not finish')
    expect(opened(/sleep 9/)).toHaveTextContent('What came back was not written down.')
    expect(screen.queryByText(/Running/)).toBeNull()
  })

  it('a session that stops while it is shown ends its open call at the last read', async () => {
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: page({ live: true, events: waiting, next_after: 200 }),
      [`GET /api/chats/${GOLDEN_SID}/transcript?after=200&limit=100`]: page({ live: false, events: [], next_after: 200 }),
    })
    vi.useFakeTimers()
    mount()
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
    expect(stateOf(deed(/sleep 9/))).toBe('running')
    await act(async () => void (await vi.advanceTimersByTimeAsync(1000)))
    expect(stateOf(deed(/sleep 9/))).toBe('interrupted')
  })

  it.each([
    [false, 'interrupted'],
    [true, 'running'],
  ])('live %s: only the call without an answer is %s, the others stay as they ended', async (live, last) => {
    const after = Math.max(...GOLDEN.events.map((e) => e.end)) / 100
    serve([...GOLDEN.events, toolUse(Math.ceil(after) + 1, 'toolu_tail', 'Bash', { command: 'sleep 99' })], { live })
    mount()
    await screen.findByText('I will read the page first.')
    const states = Array.from(talk().querySelectorAll('.as-fold[data-state]')).map((n) => n.getAttribute('data-state') ?? '')
    expect(states).toHaveLength(3)
    expect(states.slice(0, 2).every((s) => s === 'done' || s === 'failed')).toBe(true)
    expect(states[2]).toBe(last)
  })
})

describe('when there is nothing to show, it says why', () => {
  it.each([
    ['no_turn_yet', 'This chat has not started a Claude session yet.'],
    ['not_claude', 'This chat does not run on Claude, so there is no Claude session to show.'],
  ] as const)('%s', async (reason, words) => {
    h = routeFetch({ [tailUrl('cs_n')]: page({ session_id: 'cs_n', source: 'none', reason }) })
    mount({ sessionId: 'cs_n' })
    expect(await screen.findByText(words)).toBeInTheDocument()
  })

  it('an error says the words of the server, and Try again reads again', async () => {
    let n = 0
    h = routeFetch({
      [tailUrl('cs_x')]: () => {
        n += 1
        return n === 1 ? new Response(JSON.stringify({ error: { code: 'internal', message: 'The disk is busy.' } }), { status: 500, headers: { 'Content-Type': 'application/json' } }) : page({ session_id: 'cs_x', events: [userPrompt(0, 'Back again')] })
      },
    })
    mount({ sessionId: 'cs_x' })
    fireEvent.click(await screen.findByRole('button', { name: 'What happened' }))
    expect(screen.getByRole('alert')).toHaveTextContent('The disk is busy.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('Back again')
    expect(h.calls().map((c) => c.url)).toEqual(['/api/chats/cs_x/transcript?limit=100', '/api/chats/cs_x/transcript?limit=100'])
  })

  it('while it loads it says so; then it is there', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    h = routeFetch({
      'GET /api/graph/nodes/n1': async () => {
        await gate
        return { session: { id: 'cs_n1' } }
      },
      [tailUrl('cs_n1')]: page({ session_id: 'cs_n1', events: [userPrompt(0, 'Loaded')] }),
    })
    mount({ sessionId: undefined, nodeId: 'n1' })
    expect(screen.getByRole('status', { name: 'Loading the session' })).toBeInTheDocument()
    release()
    await screen.findByText('Loaded')
    expect(h.calls().map((c) => c.url)).toEqual(['/api/graph/nodes/n1', '/api/chats/cs_n1/transcript?limit=100'])
  })

  it('a node with no chat, and an agent that has not started', async () => {
    h = routeFetch({ 'GET /api/graph/nodes/n2': { session: null } })
    mount({ sessionId: undefined, nodeId: 'n2' })
    await screen.findByText('This node has no chat yet.')
    cleanup()
    h.restore()
    h = routeFetch({ 'GET /api/teams/web/agents': [] })
    mount({ sessionId: undefined, deptId: 'web', agent: 'identity' })
    await screen.findByText('That agent has not started yet.')
  })
})

describe('the session of an agent of a team', () => {
  const agentRow = (over: object): object => ({ agent: 'identity', label: 'Identity', kind: 'function', title: 'Identity', session_id: 'cs_i', node_id: 'n', run_id: 'run-1', task_id: null, state: 'done', live: false, status: 'active', own: null, effective: { model: 'sonnet' }, usage: { calls: 1, usd: 0.1, tokens_in: 1, tokens_out: 1, by_purpose: {} }, last_at: null, ...over })
  const show = async (over: object): Promise<void> => {
    h = routeFetch({ 'GET /api/teams/web/agents?run=run-1': [agentRow(over)], [tailUrl('cs_i')]: page({ session_id: 'cs_i', events: [userPrompt(0, 'Agent prompt'), assistantText(1, 'Agent answer')] }) })
    mount({ sessionId: undefined, deptId: 'web', agent: 'identity', runId: 'run-1' })
    await screen.findByText('Agent prompt')
  }

  it('has the name, the face and the model of that agent; the app is who writes to it', async () => {
    await show({})
    const head = screen.getByRole('banner')
    expect(head).toHaveTextContent('Chief of Staff')
    expect(head).toHaveTextContent('Sonnet')
    expect(head.querySelector('svg')).not.toBeNull()
    expect(names()).toEqual(['The app', 'Chief of Staff'])
  })

  it('says that it failed', async () => {
    await show({ state: 'failed' })
    expect(within(screen.getByRole('banner')).getByText('Failed')).toHaveClass('k-bad')
  })
})

describe('what came before', () => {
  it('is read when it is asked for, and stands above', async () => {
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: page({ events: [userPrompt(5, 'Newest prompt')], prev_before: 500, next_after: 600 }),
      [`GET /api/chats/${GOLDEN_SID}/transcript?before=500&limit=100`]: page({ events: [userPrompt(2, 'Older prompt')], prev_before: null }),
    })
    mount()
    await screen.findByText('Newest prompt')
    fireEvent.click(screen.getByRole('button', { name: 'Show what came before' }))
    await screen.findByText('Older prompt')
    expect(screen.queryByRole('button', { name: 'Show what came before' })).toBeNull()
    expect(within(talk()).getAllByRole('region').map((t) => t.textContent?.replace(/^You\d\d:\d\d/, ''))).toEqual(['Older prompt', 'Newest prompt'])
  })
})

it('the stylesheet has no colour of its own', () => {
  expect(sessionCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
})
