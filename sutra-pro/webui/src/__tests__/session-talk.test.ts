import { describe, expect, it } from 'vitest'
import { buildConversation } from '../components/session/sessionModel'
import { talkOf, talkText } from '../components/session/talkModel'
import type { Said } from '../components/session/talkModel'
import type { CallSession, CallSessions, RunningCall } from '../hooks/useCallSessions'
import { assistantText, engineCall, event, toolResult, toolUse } from '../test/sessionKit'

/** The talk of an engine's agent is put together from the rows of its calls and the Claude sessions that those kept. */
const calls = (sessions: Record<string, CallSession> = {}, running: RunningCall | null = null): CallSessions => ({ sessions: new Map(Object.entries(sessions)), missing: new Map(), reading: new Set(), running, ask: () => {} })
const row = (i: number, t: string, turn: string, over: Record<string, unknown> = {}) => engineCall(i, 'W-3', { t, raw: { prompt: `CHARTER: a page.\n\nYOUR TURN:${turn}`, seconds: 60, ...over } })
const talk = (rows: ReturnType<typeof row>[], c = calls(), liveText = ''): Said[] => talkOf({ turns: buildConversation(rows, 'engine', 'ended'), told: 'app', calls: c, liveText })
const said = (s: Said): string => [s.who, s.to && `to ${s.to}`, s.text].filter(Boolean).join(': ')
const kept = (session: string) => ({ tools: { cwd: 'out', session, calls: [] } })
const at = (t: string, e: ReturnType<typeof event>) => ({ ...e, ts: `2026-12-01T${t}.000Z` })

describe('what woke an agent', () => {
  it('a workflow to make, by its name and what it is for', () => {
    expect(said(talk([row(1, '10:05:00', '\nYOUR WORKFLOW: {"name": "Refund rules", "purpose": "How much goes back."}')])[0])).toBe('app: Make **Refund rules**. How much goes back.')
  })
  it('a second try, with what failed', () => {
    expect(said(talk([row(1, '10:05:00', '\nATTEMPT 2 OF 3. It failed:\n- the file is not there')])[0])).toMatch(/^app: Try 2 of 3\. The last try failed: the file is not there$/)
  })
  it('a message, from the one who wrote it', () => {
    const raw = { prompt: 'CHAT:\n[40] W-4.4 Builder: @Coordination It is ready.\n\nYOUR TURN:\nReply.' }
    expect(said(talk([row(1, '10:05:00', '', raw)])[0])).toBe('W-4.4 Builder: It is ready.')
  })
  it('it stands at the time the call began, the answer at the time it ended', () => {
    const [woke, answer] = talk([row(1, '10:05:00', '\nReply.')])
    expect([woke.at, answer.at]).toEqual(['2026-12-01T10:04:00.000Z', '2026-12-01T10:05:00.000Z'])
  })
})

describe('the steps of its calls', () => {
  const both: CallSession = {
    more: false,
    events: [
      at('10:04:10', assistantText(1, 'I look first.')),
      at('10:04:20', toolUse(2, 'a', 'Bash', { command: 'ls' })),
      at('10:04:21', toolResult(3, 'a', 'one')),
      at('10:04:50', assistantText(4, 'reply of call 1')),
      at('10:06:10', assistantText(5, 'I put it right.')),
    ],
  }
  const rows = [row(1, '10:05:00', '\nReply.', kept('s')), row(2, '10:07:00', '\nReply.', kept('s'))]

  it('a second try goes on in the session of the first: each call has its own part of it, and nothing twice', () => {
    expect(talk(rows, calls({ s: both })).filter((s) => s.who === 'agent').map((s) => s.text)).toEqual(['I look first.', 'reply of call 1', 'I put it right.', 'reply of call 2'])
  })

  it('a session that is longer than what is held says that its beginning is missing', () => {
    const notes = talk([rows[0]], calls({ s: { ...both, more: true } })).flatMap((s) => s.parts).filter((p) => p.kind === 'note')
    expect(notes.map((n) => (n.kind === 'note' ? n.text : ''))).toEqual(['The first steps of this call are not shown.'])
  })

  it('the call that goes on shows its steps, and what it has written since', () => {
    const running = { call: 3, session: 'now', live: true }
    const now: CallSession = { more: false, events: [at('10:08:00', toolUse(9, 'b', 'Bash', { command: 'make' }))] }
    const shown = talk([rows[0]], calls({ s: both, now }, running), '{"say": "Nearly the')
    expect(shown.slice(-2).map((s) => [s.text, s.parts.map((p) => p.kind)])).toEqual([['', ['tool']], ['Nearly the', []]])
    // its row is written a moment after it ended: from then on it is that call, and is not there twice
    const done = talk([...rows.slice(0, 1), row(3, '10:09:00', '\nReply.', kept('now'))], calls({ s: both, now }, { ...running, live: false }))
    expect(done.flatMap((s) => s.parts).filter((p) => p.kind === 'tool')).toHaveLength(2)
  })
})

it('as text: a turn each, with what was done under it', () => {
  const text = talkText(talk([row(1, '10:05:00', '\nReply.', kept('s'))], calls({ s: { more: false, events: [at('10:04:20', toolUse(2, 'a', 'Bash', { command: 'false' })), at('10:04:21', toolResult(3, 'a', 'no', {}, true))] } })), (s) => (s.who === 'agent' ? 'Builder 1' : 'The app'))
  expect(text.replace(/\d\d:\d\d/g, 'hh:mm').split('\n\n').slice(-2)).toEqual(['Builder 1, hh:mm\n- Ran false, failed', 'Builder 1, hh:mm\nreply of call 1'])
})
