/** The session feed: the typed client for one Claude session's transcript.
 *
 *  Backend (reads need no token; every record is redacted by the server before it is sent):
 *    GET /api/chats/{sid}/transcript   -> TranscriptPage   (the session-feed route, router `session_feed.py`)
 *    GET /api/tasks/{id}               -> TaskOut          (sutra_app/orchestrator/api/tasks.py:115; models.py:622)
 *  and the three reads that find a session from something else:
 *    GET /api/graph/nodes/{id}         -> NodeDetail.session            (graph.py:51)
 *    GET /api/teams/{dept}/agents      -> TeamAgent[]                   (agent_chats.py, chat.ts `fetchTeamAgents`)
 *    GET /api/chats?node_id=           -> ChatSessionOut[]              (chat.py:57-64, chat.ts `fetchNodeChatSessions`)
 *
 *  The client names only the chat session id (`cs_...`) — never a path, a Claude uuid or a folder.
 *  The cursor is a byte offset into the session file: `after` tails newer events, `before` pages earlier
 *  ones, neither reads the newest `limit`. Nothing here writes, and nothing here is sample data. */
import { api, ApiError } from './client'
import { fetchNodeChatSessions, fetchTeamAgents } from './chat'
import type { TeamAgent } from './chat'
import type { NodeDetailWire, UsageTotalsWire } from './node'

// ---- the wire ------------------------------------------------------------------------------------

/** Why a page has no events (the server's `reason`; '' when there are events). */
export type TranscriptReason = '' | 'no_turn_yet' | 'not_claude' | 'file_missing' | 'no_run' | 'no_calls'

/** One event: a line of the session file (claude), an engine call (engine), a line that is not JSON (unparsed) or a record the server could
 *  not serve (`unreadable`: too long for its reader, or holding a character no body can carry; `raw.reason` says which, and the
 *  conversation draws it as a quiet row at its place).
 *  `off`/`end` are the byte offsets of the line start/end; `cut` is true when a string was capped at 20,000 chars. */
export interface TranscriptEvent {
  off: number
  end: number
  kind: string
  ts: string | null
  raw: Record<string, unknown>
  cut: boolean
}

/** The agent a session belongs to, when it is one of a team's. */
export interface TranscriptAgent {
  name: string
  kind: string
  run_id: string | null
  task_id: string | null
}

/** The facts to continue the session in Claude Code (only when the chat row recorded them). */
export interface TranscriptResume {
  cwd: string
  session_id: string
}

/** From the first 64 KB and the tail chunk of the file — the first page only (the request had no `after`). */
export interface TranscriptMeta {
  model: string | null
  version: string | null
  cwd: string | null
  started_at: string | null
  last_at: string | null
  usd: number | null
}

/** The engine call in flight (engine source only). */
export interface TranscriptLiveCall {
  call: number
  since: number
  step: number
  text: string
  tool: string
  tools: number
  /** The Claude session the call keeps (D891): `?call=<call>` reads it while the call runs. Null or absent when it keeps none. */
  session?: string | null
}

/** One message of the team's chat that an engine agent wrote or that was for it (D892). `who` and `to` are the engine's names ("user" is the owner). */
export interface TranscriptMessage {
  id: number
  ts: string | null
  who: string
  to: string[]
  text: string
}

/** The answer of GET /api/chats/{sid}/transcript. */
export interface TranscriptPage {
  session_id: string
  source: 'claude' | 'engine' | 'none'
  reason: TranscriptReason
  agent: TranscriptAgent | null
  live: boolean
  provider_session_id: string | null
  resume: TranscriptResume | null
  events: TranscriptEvent[]
  /** Pass as `after` for newer events; unchanged when there are none. */
  next_after: number
  /** Pass as `before` for earlier events; null = at the start of the file. */
  prev_before: number | null
  /** The source file's current size in bytes. */
  size: number
  /** `after` was past the end: discard the list and use this page (it is the tail). */
  reset: boolean
  /** Records withheld in THIS page's byte range, by type. */
  skipped: Record<string, number>
  meta: TranscriptMeta | null
  live_call: TranscriptLiveCall | null
  truncated: boolean
  /** True for the engine source only (D891): the agent's run goes on, so it may start another call although none runs now. */
  run_live?: boolean
  /** The engine source only (D892): the agent's newest messages, oldest first; fewer on a page of newer events (keep what you have, by id). */
  messages?: TranscriptMessage[]
}

/** TaskOut — models.py:622. */
export interface TaskOut {
  id: string
  dept_id: string
  dept_name: string
  scope_node_id: string | null
  title: string
  status: string
  run_id: string | null
  parent_task_id: string | null
  depends_on: string[]
  outcome: string
  created_at: string
  started_at: string | null
  ended_at: string | null
  usage: UsageTotalsWire
}

// ---- the transcript ------------------------------------------------------------------------------

// Every id in a URL (design 6.1); chat.py:29 and graph.py:22 use the same pattern.
const ID_PATTERN = /^[A-Za-z0-9_.:\-]{1,120}$/

const enc = encodeURIComponent

/** How many events a page asks for unless told otherwise (the route allows 1..200). */
export const PAGE_LIMIT = 100
const MAX_LIMIT = 200
/** The longest search the route takes. */
export const MAX_QUERY_CHARS = 200

export interface TranscriptOpts {
  /** Events whose line starts at or after this byte offset (tailing). */
  after?: number
  /** Events that end at or before this byte offset (an earlier page). */
  before?: number
  limit?: number
  /** Keep events whose redacted text contains it (trimmed, cut to 200 chars). */
  q?: string
  /** The engine call whose persisted Claude session to read. */
  call?: number
}

const notFound = (path: string): ApiError => new ApiError(404, `GET ${path} -> 404`, 'not_found')

function offset(name: string, n: number): number {
  if (!Number.isInteger(n) || n < 0) throw new ApiError(422, `${name} must be a whole number of bytes, 0 or more`, 'validation')
  return n
}

/** GET /api/chats/{sid}/transcript. No cursor = the newest `limit` events. `after` and `before` together is a
 *  mistake the server refuses (422); it is refused here first, before any request. A session id the server could
 *  never answer is a local 404 (never sent). */
export function fetchTranscript(sid: string, opts: TranscriptOpts = {}): Promise<TranscriptPage> {
  const base = `/api/chats/${enc(sid)}/transcript`
  if (!ID_PATTERN.test(sid)) return Promise.reject(notFound(base))
  const { after, before, call, q } = opts
  if (after !== undefined && before !== undefined) {
    return Promise.reject(new ApiError(422, 'after and before cannot be used together', 'validation'))
  }
  try {
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(opts.limit ?? PAGE_LIMIT)))
    const parts: string[] = []
    if (after !== undefined) parts.push(`after=${offset('after', after)}`)
    if (before !== undefined) parts.push(`before=${offset('before', before)}`)
    if (call !== undefined) parts.push(`call=${offset('call', call)}`)
    parts.push(`limit=${limit}`)
    const needle = (q ?? '').trim().slice(0, MAX_QUERY_CHARS)
    if (needle) parts.push(`q=${enc(needle)}`)
    return api.get<TranscriptPage>(`${base}?${parts.join('&')}`)
  } catch (e) {
    return Promise.reject(e)
  }
}

/** The plain link that downloads the redacted session as `session.jsonl` (at most 6 MB; `X-Truncated: 1` when cut). */
export function transcriptDownloadHref(sid: string): string {
  return `/api/chats/${enc(sid)}/transcript?format=jsonl`
}

/** GET /api/tasks/{id} — the task behind a step: its run, its team, its state. */
export function fetchTask(taskId: string): Promise<TaskOut> {
  const path = `/api/tasks/${enc(taskId)}`
  if (!ID_PATTERN.test(taskId)) return Promise.reject(notFound(path))
  return api.get<TaskOut>(path)
}

// ---- finding the session -------------------------------------------------------------------------

/** What to show a session of: a chat session id, a graph node, or a team (with an agent, and optionally a run).
 *  Precedence: sessionId > nodeId > deptId. */
export interface SessionTarget {
  sessionId?: string
  nodeId?: string
  deptId?: string
  agent?: string
  runId?: string
}

export type SessionResolution =
  | { kind: 'session'; sid: string; agent?: TeamAgent }
  | { kind: 'none'; reason: string }

/** Turn a target into a chat session id. "No session yet" is an answer (`kind:'none'` + a sentence), not an error;
 *  a failed read throws the ApiError. */
export async function resolveSessionTarget(target: SessionTarget): Promise<SessionResolution> {
  const { sessionId, nodeId, deptId, agent, runId } = target
  if (sessionId) return { kind: 'session', sid: sessionId }

  if (nodeId) {
    if (!ID_PATTERN.test(nodeId)) throw notFound(`/api/graph/nodes/${enc(nodeId)}`)
    const detail = await api.get<NodeDetailWire>(`/api/graph/nodes/${enc(nodeId)}`)
    const sid = detail.session?.id
    return sid ? { kind: 'session', sid } : { kind: 'none', reason: 'This node has no chat yet.' }
  }

  if (deptId && agent) {
    const rows = await fetchTeamAgents(deptId, runId)
    const row = rows.find((r) => r.agent === agent)
    return row && row.session_id
      ? { kind: 'session', sid: row.session_id, agent: row }
      : { kind: 'none', reason: 'That agent has not started yet.' }
  }

  if (deptId) {
    const sessions = await fetchNodeChatSessions(deptId)
    const chat = sessions.find((s) => s.kind === 'department' && s.status === 'active')
    return chat ? { kind: 'session', sid: chat.id } : { kind: 'none', reason: 'This team has no chat yet.' }
  }

  return { kind: 'none', reason: 'There is no session to show.' }
}

// ---- words ---------------------------------------------------------------------------------------

const REASON_WORDS: Record<string, string> = {
  no_turn_yet: 'This chat has not started a Claude session yet.',
  not_claude: 'This chat does not run on Claude, so there is no Claude session to show.',
  file_missing: 'The session file could not be found on this computer.',
  no_run: 'This team has not started a run yet.',
  no_calls: 'This run has not made a call yet.',
  // the view's own code (not the server's): an engine agent whose calls file holds no row of it
  no_agent_calls: 'This agent has not run yet.',
}

/** A `reason` as a sentence: the server's codes get their copy; a sentence passes through. */
export function reasonCopy(reason: string): string {
  return REASON_WORDS[reason] ?? reason
}
