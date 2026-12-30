import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import engineEvents from './fixtures/session/engine-calls.events.json'
import { AgentSession } from '../components/session/AgentSession'
import { CALL_SESSIONS_MAX } from '../hooks/useCallSessions'
import { clock } from '../lib/when'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { GOLDEN, GOLDEN_SID, assistantText, engineCall, page, tailUrl, toolResult, toolUse, userPrompt } from '../test/sessionKit'

/** An agent of a run: each of its calls has a row with the prompt and the answer. A call that kept its Claude session has every step too, and what came back. */
const SID = 'cs_w3'
const AGENT_LINE = 'What its tools answered, and what it thought, was not kept.'
const CALL_LINE = 'What its tools answered in this call, and what it thought, was not kept.'
const MORE = 'Show its steps, and what came back'

/** Each call ends at its own minute, after its steps. */
const endOf = (i: number): string => `10:${String(i).padStart(2, '0')}:00`
const kept = (i: number, session = `s-${i}`) => engineCall(i, 'W-3', { t: endOf(i), raw: { tools: { cwd: 'out', calls: [{ n: 1, name: 'Bash', input: { command: 'ls' }, ok: true }], files_written: [], session } } })
const none = (i: number) => engineCall(i, 'W-3', { t: endOf(i) })
const stepsUrl = (call: number): string => `GET /api/chats/${SID}/transcript?call=${call}&limit=200`
const steps = (i: number, words = `The last words of call ${i}.`) => page({ session_id: SID, events: [userPrompt(i * 4, `prompt of call ${i}`), toolUse(i * 4 + 1, `t${i}`, 'Bash', { command: 'ls out' }), toolResult(i * 4 + 2, `t${i}`, `footer-${i}.css`), assistantText(i * 4 + 3, words)] })

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  const missed = h?.unmatched() ?? []
  h?.restore()
  h = null
  expect(missed).toEqual([])
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  expect(said).toEqual([])
})
const show = (events: unknown[], extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}): void => {
  h = routeFetch({ [tailUrl(SID)]: page({ session_id: SID, source: 'engine', agent: { name: 'W-3', kind: 'step', run_id: 'r1', task_id: 't1' }, events: events as never, ...over }), ...extra } as never)
  render(<AgentSession sessionId={SID} />)
}
const turnWith = (text: string): HTMLElement => screen.getAllByRole('region').filter((r) => r.classList.contains('as-said')).find((r) => r.textContent?.includes(text)) as HTMLElement
const asked = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)

describe('a call of an agent', () => {
  it('is what the app gave it and what it answered, with the time, the model and the cost', async () => {
    show(engineEvents, { [stepsUrl(12)]: page({ session_id: SID, source: 'none', reason: 'file_missing' }) })
    await screen.findByText('What does the client want?')
    const told = turnWith('What does the client want?')
    expect(told).toHaveAccessibleName(/^The app/)
    expect(told).not.toHaveTextContent('You are Asha.')
    fireEvent.click(within(told).getByRole('button', { name: 'What it was given' }))
    expect(within(told).getByRole('group', { name: 'Standing instructions' })).toHaveTextContent('You are Asha.')
    expect(within(told).getByRole('group', { name: 'Prompt' })).toHaveTextContent('What does the client want?')
    const answer = turnWith('A landing page.')
    expect(within(answer).getByText(clock('2026-12-05T10:00:00Z'))).toHaveAttribute('title', expect.stringMatching(/3\.5 s, 800 tokens read, 120 written, \$0\.01$/))
    // it is known that a tool was used, and how it ended only where that was written down
    expect(within(answer).getAllByRole('button').map((b) => b.textContent)).toEqual(['Read brief.md', 'Ran lsfailed', 'Read https://example.test'])
    fireEvent.click(within(answer).getByRole('button', { name: 'Read brief.md' }))
    expect(answer).toHaveTextContent('What came back was not kept.')
  })

  it('has no time when none was written down, and no head that says "since" and nothing', async () => {
    show([engineCall(1, 'W-3', { ts: null }), engineCall(2, 'W-3', { ts: '10:00:01' })], {}, { meta: { model: 'model-x', version: null, cwd: null, started_at: null, last_at: null, usd: null } })
    await screen.findByText('prompt of call 2')
    expect(screen.getAllByRole('region', { name: 'W-3' })).toHaveLength(2)
    expect(screen.getByRole('banner')).not.toHaveTextContent('since')
  })

  it('the call that goes on shows what it has answered so far', async () => {
    show([none(1)], {}, { live: true, live_call: { call: 13, since: 1, step: 1, text: 'Drafting the hero section', tool: '', tools: 0 } })
    await screen.findByText('Drafting the hero section')
    expect(screen.getByText('W-3 is at work')).toBeInTheDocument()
  })
})

describe('the steps of a call that kept its session', () => {
  it('stand in the talk: each thing it did with what came back, and its words', async () => {
    show([none(11), kept(12)], { [stepsUrl(12)]: steps(12) })
    await screen.findByText('The last words of call 12.')
    fireEvent.click(screen.getByRole('button', { name: /^Ran ls out/ }))
    expect(screen.getByText(/footer-12\.css/)).toBeInTheDocument()
    // the prompt is said once, by the row; the tools of the row are the same ones, told better by the steps
    expect(screen.getAllByText('prompt of call 12')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: /^Ran / })).toHaveLength(1)
    expect(asked()).toEqual([tailUrl(SID), stepsUrl(12)])
  })

  it('are read for the newest calls; an older one says that it has them, and shows them when it is asked', async () => {
    const all = Array.from({ length: CALL_SESSIONS_MAX + 1 }, (_, i) => kept(i + 1))
    const read = all.map((_, i) => [stepsUrl(i + 1), steps(i + 1)])
    const newer = all.map((_, i) => [stepsUrl(i + 1).replace('?', '?after=0&'), { ...steps(i + 1), events: [] }])
    show(all, Object.fromEntries([...read, ...newer]))
    await screen.findByText(`The last words of call ${CALL_SESSIONS_MAX + 1}.`)
    expect(asked()).not.toContain(stepsUrl(1))
    fireEvent.click(screen.getByRole('button', { name: MORE }))
    await screen.findByText('The last words of call 1.')
    expect(asked().filter((u) => u === stepsUrl(1))).toHaveLength(1)
    expect(screen.queryByRole('button', { name: MORE })).toBeNull()
  })

  it('that are not on this computer any more: it says so, and what the row knows stays', async () => {
    show([kept(12)], { [stepsUrl(12)]: page({ session_id: SID, source: 'none', reason: 'file_missing' }) })
    await screen.findByText('Its steps are not on this computer any more.')
    expect(turnWith('reply of call 12')).toHaveTextContent('Ran ls')
  })

  it('that could not be read can be asked for again', async () => {
    let n = 0
    show([kept(12)], { [stepsUrl(12)]: () => (++n === 1 ? new Response('{}', { status: 500 }) : steps(12)) })
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await screen.findByText('The last words of call 12.')
    expect(screen.queryByText(/could not be read/)).toBeNull()
  })

  it('Open in Claude Code asks the newest kept call for its session', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    show([kept(12), none(13)], { [stepsUrl(12)]: steps(12), [`GET /api/chats/${SID}/transcript?call=12&limit=1`]: page({ session_id: SID, resume: { cwd: '/work/x', session_id: 's-12' } }) })
    await screen.findByText('The last words of call 12.')
    fireEvent.click(screen.getByRole('button', { name: 'Open in Claude Code' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('cd /work/x && claude --resume s-12'))
  })
})

describe('what was not kept', () => {
  it('an agent whose calls all kept no session says it once, over the talk, and in the raw lines too', async () => {
    show([none(1), engineCall(2, 'W-3', { raw: { tools: { cwd: 'x', session: null } } }), engineCall(3, 'W-3', { raw: { tools: { cwd: 'x', session: '' } } })])
    await screen.findByText('reply of call 3')
    expect(screen.getAllByText(/was not kept/).map((n) => n.textContent)).toEqual([AGENT_LINE])
    expect(screen.getByText(AGENT_LINE).compareDocumentPosition(turnWith('prompt of call 1')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Open in Claude Code' })).toBeNull()
    expect(asked()).toEqual([tailUrl(SID)])
    fireEvent.click(screen.getByRole('radio', { name: 'Raw lines' }))
    expect(screen.getByText(AGENT_LINE)).toBeInTheDocument()
  })

  it('beside calls that kept theirs, only the call that did not says so', async () => {
    show([kept(1), none(2), kept(3)], { [stepsUrl(1)]: steps(1), [stepsUrl(3)]: steps(3) })
    await screen.findByText('The last words of call 3.')
    expect(screen.getAllByText(/was not kept/).map((n) => n.textContent)).toEqual([CALL_LINE])
    expect(turnWith('reply of call 2')).toHaveTextContent(CALL_LINE)
  })

  it('a session of Claude is its own record: nothing is said to be missing', async () => {
    h = routeFetch({ [tailUrl(GOLDEN_SID)]: { ...GOLDEN } })
    render(<AgentSession sessionId={GOLDEN_SID} />)
    await screen.findByText('I will read the page first.')
    expect(screen.queryByText(/What its tools answered/)).toBeNull()
  })

  it('an agent with no call yet has nothing that could be missing', async () => {
    show([])
    await screen.findByText('This agent has not run yet.')
    expect(screen.queryByText(/was not kept/)).toBeNull()
  })
})
