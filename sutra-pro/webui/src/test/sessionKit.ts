/** Test helpers for the session view: transcript pages and records built by hand, so a test says exactly what it feeds the component.
 *  Test-only (src/test/ is outside the production scans). Nothing here reaches a server. */
import golden from '../__tests__/fixtures/session/page-claude.json'
import type { TranscriptEvent, TranscriptPage } from '../api/sessionFeed'

/** The golden Claude page (F11) exactly as the server sent it. */
export const GOLDEN = golden as unknown as TranscriptPage
export const GOLDEN_SID = GOLDEN.session_id

/** The tail request of a chat session: what the view asks for first. */
export const tailUrl = (sid: string): string => `GET /api/chats/${sid}/transcript?limit=100`

/** A page of events; every field the server sends, with the defaults of a finished Claude session. */
export function page(over: Partial<TranscriptPage> = {}): TranscriptPage {
  return {
    session_id: GOLDEN_SID,
    source: 'claude',
    reason: '',
    agent: null,
    live: false,
    provider_session_id: null,
    resume: null,
    events: [],
    next_after: 0,
    prev_before: null,
    size: 0,
    reset: false,
    skipped: {},
    meta: null,
    live_call: null,
    truncated: false,
    ...over,
  }
}

/** An event whose line starts at byte `i * 100` (so offsets sort like the file). */
export function event(i: number, raw: Record<string, unknown>, over: Partial<TranscriptEvent> = {}): TranscriptEvent {
  const kind = typeof raw.type === 'string' ? raw.type : 'unknown'
  return { off: i * 100, end: i * 100 + 100, kind, ts: `2026-12-01T10:00:${String(i % 60).padStart(2, '0')}.000Z`, raw, cut: false, ...over }
}

/** One engine call row as the server sends it. The engine writes `raw.t` as its local clock `HH:MM:SS` with no date; the server turns that into the real
 *  ISO time `ts` (the date of `calls.jsonl`), or sends `ts: null` when it cannot. Pass `ts: undefined` for the default (an ISO time that matches `t`). */
export function engineCall(i: number, fn: string, over: { t?: string; ts?: string | null; raw?: Record<string, unknown> } = {}): TranscriptEvent {
  const t = over.t ?? `10:00:${String(i % 60).padStart(2, '0')}`
  const ts = over.ts === undefined ? `2026-12-01T${t}.000Z` : over.ts
  return {
    off: i * 100,
    end: i * 100 + 100,
    kind: 'call',
    ts,
    raw: { id: i, fn, step: 1, cycle: 0, t, seconds: 1.5, model: 'model-x', provider: 'prov-x', usd: 0.01, system: 'sys', prompt: `prompt of call ${i}`, raw: `reply of call ${i}`, ...over.raw },
    cut: false,
  }
}

export const userPrompt = (i: number, text: string): TranscriptEvent =>
  event(i, { type: 'user', uuid: `u${i}`, message: { role: 'user', content: text } })

export const assistantText = (i: number, text: string, messageId = `msg-${i}`): TranscriptEvent =>
  event(i, { type: 'assistant', uuid: `a${i}`, message: { id: messageId, role: 'assistant', model: 'm-1', content: [{ type: 'text', text }] } })

export const toolUse = (i: number, id: string, name: string, input: Record<string, unknown>, messageId = `msg-${i}`): TranscriptEvent =>
  event(i, { type: 'assistant', uuid: `a${i}`, message: { id: messageId, role: 'assistant', model: 'm-1', content: [{ type: 'tool_use', id, name, input }] } })

export const toolResult = (i: number, id: string, content: string, extra: Record<string, unknown> = {}, isError = false): TranscriptEvent =>
  event(i, {
    type: 'user',
    uuid: `r${i}`,
    ...extra,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] },
  })

export const thinking = (i: number, text: string, ms = 4000): TranscriptEvent =>
  event(i, {
    type: 'assistant',
    uuid: `t${i}`,
    thinkingDurationMs: ms,
    message: { id: `msg-${i}`, role: 'assistant', model: 'm-1', content: [{ type: 'thinking', thinking: text, signature: 's' }] },
  })

/** n plain user records, starting at event index `from`. */
export function many(from: number, n: number): TranscriptEvent[] {
  return Array.from({ length: n }, (_, k) => userPrompt(from + k, `prompt ${from + k}`))
}
