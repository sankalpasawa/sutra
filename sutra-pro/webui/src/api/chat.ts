/** Project chat: reading a chat session's history + state, and sending the owner's
 *  line. Wire shapes mirror the orchestrator's Pydantic models faithfully — nothing
 *  here is invented.
 *
 *  Reads  (no token needed on loopback, but `api` attaches it anyway):
 *    GET /api/chats/{sid}                     -> ChatSessionOut            (sutra_app/orchestrator/api/chat.py:68-69; models.py:205-224)
 *    GET /api/chats/{sid}/messages?after&limit-> MessagePage (oldest first)(chat.py:70-78; MessagePage chat.py:32-34; ChatMessageOut models.py:495-520)
 *    GET /api/chats?node_id=                   -> ChatSessionOut[]          (chat.py:59-66) — used to resolve a node's chat session id
 *    GET /api/chats/{sid}/turn                 -> TurnSnapshot | {live:false}(chat_v2.py:300-308)
 *  Write (RULE 7 — WIRED here and from the composer, but NEVER called against a live
 *  server; tests exercise it with a stubbed fetch only):
 *    POST /api/chats/{sid}/messages {text}     -> 202 Accepted (org) | 200 Delivery (team)
 *                                                (agent.py:78-93; ChatPost models.py:565-585; Accepted 587-589; Delivery 592-595)
 */
import { api } from './client'
import { parseCard } from './chatCards'
import type { ChatCard } from './chatCards'

/* ---------------- wire shapes (subset the chat column reads) ---------------- */

/** One stored chat message (models.py:495-520). Only the fields the chat column
 *  needs are typed; the server sends more, which we ignore. */
export interface ChatMessageOut {
  id: number
  session_id: string
  role: 'user' | 'agent' | 'system'
  who: string
  kind: 'text' | 'question' | 'card' | 'note' | 'error'
  text: string
  state?: 'ok' | 'pending' | 'error'
  at: string
}

/** GET /api/chats/{sid}/messages (chat.py:32-34). */
export interface MessagePage {
  messages: ChatMessageOut[]
  next_after: number
}

/** A chat session (models.py:205-224). `live` is present only while a turn streams. */
export interface ChatSessionOut {
  id: string
  node_id: string
  kind: 'org' | 'department' | 'division' | 'function' | 'step' | 'legacy'
  title: string
  writable: boolean
  status: 'active' | 'archived'
  filed_under?: string | null
  last_message_id: number
  /** The org conversation's progress phase (models.py:218 — the org chat only; left out
   *  for every other session). The Home org thread renders it as a progress strip. */
  phase?: 'reading' | 'planning' | 'building' | 'working' | 'ready' | null
  /** The four fields below are on the wire already (models.py:211-224). */
  provider_session_id?: string | null
  connector?: string
  model?: string
  run_id?: string | null
  live?: { generation_id?: string; seq?: number; state?: string; attempt_no?: number } | null
}

/** GET /api/chats/{sid}/turn (chat_v2.py:300-308): a live turn's snapshot, or {live:false}. */
export interface TurnSnapshot {
  live: boolean
  [k: string]: unknown
}

/** POST /api/chats/{sid}/messages answers (agent.py:88-92): the org chat 202-Accepts and
 *  runs the turn behind it; a team chat 200-Delivers. Both carry the stored id of the
 *  owner's line. */
export interface SendAccepted {
  message_id: number
  turn: 'started' | 'queued'
}
export interface SendDelivery {
  message_id: number
  delivered: 'answer' | 'follow_up'
  task_id: string
}
export type SendResult = SendAccepted | SendDelivery

/* ---------------- the UI's message shape ---------------- */

/** The send lifecycle of the owner's own line (optimistic): it is pending until the
 *  POST settles, then sent, or failed with the server's words. A stored message has
 *  no `send`. */
export type SendState = 'pending' | 'sent' | 'failed'

export interface ThreadMessage {
  /** `m-<backend id>` for a stored message; an opaque `p-<n>` for a pending optimistic line. */
  id: string
  role: 'user' | 'agent' | 'system'
  /** the author as the store records it: 'user' for the owner, else the agent/system name. */
  who: string
  text: string
  kind: ChatMessageOut['kind']
  at?: string
  send?: SendState
  /** the server's words when `send` is 'failed'. */
  error?: string
}

/* ---------------- mappers (pure) ---------------- */

/** A stored message → the UI shape. Faithful: no field invented. */
export function mapChatMessage(m: ChatMessageOut): ThreadMessage {
  return { id: `m-${m.id}`, role: m.role, who: m.who, text: m.text, kind: m.kind, at: m.at }
}

/* ---------------- reads ---------------- */

const enc = encodeURIComponent

/** GET /api/chats/{sid}/messages — oldest first, newest page up to `limit` (1..500). */
export function fetchChatHistory(sid: string, after = 0, limit = 200): Promise<MessagePage> {
  return api.get<MessagePage>(`/api/chats/${enc(sid)}/messages?after=${after}&limit=${limit}`)
}

/** Messages per page of the history read (the server's own limit is 500). */
export const TAIL_PAGE = 200
/** The newest messages kept of a long history. */
export const TAIL_KEEP = 300
/** Pages read at most (20 x 200 = 4000 messages; a chat longer than that shows the newest of its first 4000: the route has no `before`). */
export const TAIL_MAX_PAGES = 20

/** GET /api/chats/{sid}/messages, paged to the END: `after=0` is the OLDEST page, so the newest messages are on the
 *  last one. Reads `after=<next_after>` until a page is shorter than the limit (at most TAIL_MAX_PAGES pages), then
 *  keeps the newest TAIL_KEEP. The view windows these client-side behind one "Show earlier messages" button. */
export async function fetchChatTail(sid: string): Promise<MessagePage> {
  const all: ChatMessageOut[] = []
  let after = 0
  let next = 0
  for (let page = 0; page < TAIL_MAX_PAGES; page += 1) {
    const got = await fetchChatHistory(sid, after, TAIL_PAGE)
    all.push(...got.messages)
    next = got.next_after
    if (got.messages.length < TAIL_PAGE || got.next_after <= after) break
    after = got.next_after
  }
  return { messages: all.slice(-TAIL_KEEP), next_after: next }
}

/** GET /api/chats/{sid} — the session's state (writable, status, a live turn when one streams). */
export function fetchChatSession(sid: string): Promise<ChatSessionOut> {
  return api.get<ChatSessionOut>(`/api/chats/${enc(sid)}`)
}

/** GET /api/chats?node_id= — a node's chat sessions. The integrator uses this to resolve
 *  the project's chat session id (the project snapshot does not carry one — see summary). */
export function fetchNodeChatSessions(nodeId: string): Promise<ChatSessionOut[]> {
  return api.get<ChatSessionOut[]>(`/api/chats?node_id=${enc(nodeId)}`)
}

/** GET /api/chats/{sid}/turn — where an in-progress turn is, or {live:false}. */
export function fetchChatTurn(sid: string): Promise<TurnSnapshot> {
  return api.get<TurnSnapshot>(`/api/chats/${enc(sid)}/turn`)
}

/* ---------------- write (WIRED, never invoked against a live server — RULE 7) ---------------- */

/** The longest line the composer and the store accept (ChatPost.text, models.py:566). */
export const MAX_MESSAGE_CHARS = 8000

/** POST /api/chats/{sid}/messages {text}. Returns the stored id of the owner's line
 *  (Accepted for the org chat, Delivery for a team chat). */
export function sendChatMessage(sid: string, text: string): Promise<SendResult> {
  return api.post<SendResult>(`/api/chats/${enc(sid)}/messages`, { text })
}

/* ======================================================================================
 *  CHAT SYSTEM — the rest of the live chat engine (migration of chat_live_*.js, chat_view.js,
 *  chat_composer.js, chat_search.js, model_pick.js, agent_chats.js, function_chat.js).
 *  Every wire shape below is read off the orchestrator's router + Pydantic models; file:line
 *  citations accompany each. Writes that spend model quota (direct/retry/steer) are WIRED here
 *  and exercised ONLY with a stubbed fetch — never against a live server (RULE 5/7).
 * ==================================================================================== */

/** The settled provider blocks of a chat turn (library/chat.py:54-63). A reply stores these in
 *  order (`ordered`), so the view draws text, thinking and tool calls exactly as they ran. */
export interface ChatBlock {
  type: 'text' | 'thinking' | 'tool_use' | 'tool_result'
  kind: 'read' | 'edit' | 'run' | 'search' | 'web' | 'other'
  name: string
  text: string
  truncated?: boolean
  is_error?: boolean
}

/** A fuller stored message than the subset above: the live chat column needs blocks, the turn it
 *  answers, which attempt it is, and the {provider,model} that wrote it (models.py:495-520). */
export interface ChatMessageFull extends ChatMessageOut {
  blocks?: ChatBlock[]
  turn?: number
  attempt?: number
  ordered?: boolean
  superseded?: boolean
  via?: { provider?: string; model?: string } | null
  mode?: 'ask' | null
  client_id?: string | null
  attachments?: Array<Record<string, unknown>>
  /** the stored ChatCard (models.py `ChatCard` union) of a `kind: "card"` message; read it with `parseCard`. */
  card?: unknown
  pause?: string | null
  answered_by?: number | null
  task_id?: string | null
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export const PROVIDER_NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex' }

/* ---------------- provider pill + model/effort picker (model_pick.js, chat_pill.js) ---------------- */

/** One model a chat can run on, as the picker lists it (chat_models.py `ModelOption`; GET providers). */
export interface ModelOption {
  slug: string
  label?: string
  note?: string
  group?: string
  efforts?: Effort[]
}

/** One provider as the pill shows it (chat_models.py:36-54 `ProviderPill`; GET /api/chats/{sid}/providers,
 *  chat_v2.py:161-184 which also adds `chosen`, `chat_model`, `chat_effort`). */
export interface ProviderPill {
  name: string
  ready: boolean
  why_not?: string
  model?: string | null
  models?: string[]
  plan?: string | null
  billing?: string
  chosen?: boolean
  can_pick?: boolean
  model_options?: ModelOption[]
  chat_model?: string | null
  chat_effort?: Effort | null
}

/** GET /api/chats/{sid}/providers (chat_v2.py:161-184). `effective` is what the chat actually runs on,
 *  with where that came from (own pick / the run / the team / the policy default, D131). */
export interface ProvidersOut {
  providers: ProviderPill[]
  chosen: string | null
  kind: ChatSessionOut['kind']
  agent: string | null
  own: { provider?: string | null; model?: string | null; effort?: Effort | null } | null
  effective: { provider?: string; model?: string; effort?: Effort; source?: 'own' | 'run' | 'team' | 'default' }
  ask?: boolean
}

/** PUT /api/chats/{sid}/choice response (chat_v2.py:223-224). */
export interface ChoiceOut {
  session_id: string
  provider: string | null
  model: string | null
  effort: Effort | null
  source: string
  effective: ProvidersOut['effective']
}

/** GET /api/chats/{sid}/providers — the provider pill + model list of a chat. */
export function fetchProviders(sid: string): Promise<ProvidersOut> {
  return api.get<ProvidersOut>(`/api/chats/${enc(sid)}/providers`)
}

/** PUT /api/chats/{sid}/choice {provider, model?, effort?} — pin a provider, model or effort
 *  (chat_v2.py:186-224). `provider:null` clears the chat's own pick back to the policy default.
 *  One select changes at a time: the server keeps the other (model_pick.js choiceRequest). */
export function putChoice(sid: string, body: { provider: string | null; model?: string; effort?: Effort }): Promise<ChoiceOut> {
  return api.put<ChoiceOut>(`/api/chats/${enc(sid)}/choice`, body)
}

/** The PUT body for a single select change (model_pick.js selectRequest): a model change never
 *  re-sends the effort and the reverse, so the server keeps the stored one. Returns null when the
 *  value is not one the provider offers — nothing is sent (the select never lies). */
export function choiceForSelect(
  providers: ProviderPill[],
  which: 'model' | 'effort',
  provider: string,
  value: string,
): { provider: string | null; model?: string; effort?: Effort } | null {
  const pill = providers.find((p) => p.name === provider)
  if (!pill || !pill.ready) return null
  const options = (pill.model_options ?? []).filter((o) => (o.slug ?? '').trim() !== '')
  if (which === 'model') return options.some((o) => o.slug === value) ? { provider, model: value } : null
  const chosenModel = (pill.chat_model ?? pill.model ?? '').trim()
  const found = options.find((o) => o.slug === chosenModel)
  const allowed = found?.efforts?.filter((e) => EFFORTS.includes(e)) ?? EFFORTS
  return (allowed as readonly string[]).includes(value) ? { provider, effort: value as Effort } : null
}

/* ---------------- in-chat search (chat_search.js) ---------------- */

/** One row of GET /api/chats/search (chat_v2.py:127-134, `ChatSearch.search`). */
export interface ChatSearchRow {
  session_id: string
  message_id: number
  title: string
  snippet: string
  at: string
  archived?: boolean
}

/** The scope a search of this chat uses (chat_search.js scopeOf): a team scopes to the dept, a
 *  node chat to its node, everything else is 'all'. */
export function searchScopeOf(session: Pick<ChatSessionOut, 'kind' | 'node_id'> | undefined, deptId?: string): string {
  const s = session
  const ID = /^[a-z][a-z0-9_.-]{1,60}$/
  if (deptId && ID.test(deptId) && (s?.kind === 'department' || s?.kind === 'division')) return `dept:${deptId}`
  if (s && s.node_id && ID.test(s.node_id) && s.kind !== 'org') return `node:${s.node_id}`
  return 'all'
}

/** GET /api/chats/search?q&scope&include=archived — at most 50 matches (chat_v2.py:127-134). A blank
 *  query asks nothing (returns an empty list without a call). */
export async function searchChats(q: string, scope = 'all', includeArchived = false): Promise<ChatSearchRow[]> {
  const words = q.trim()
  if (!words) return []
  const okScope = /^(all|node:[a-z][a-z0-9_.-]{1,60}|dept:[a-z][a-z0-9_-]{1,40})$/.test(scope) ? scope : 'all'
  let path = `/api/chats/search?q=${enc(words.slice(0, 200))}&scope=${enc(okScope)}`
  if (includeArchived) path += '&include=archived'
  const out = await api.get<{ results: ChatSearchRow[] }>(path)
  return out.results ?? []
}

/* ---------------- archive / unarchive (chat_search.js archiveButton, chat_v2.py:141-159) ---------------- */

/** POST /api/chats/{sid}/archive — a mark, never a delete (chat_v2.py:141-149). */
export function archiveChat(sid: string): Promise<{ session_id: string; archived: boolean }> {
  return api.post(`/api/chats/${enc(sid)}/archive`)
}
/** POST /api/chats/{sid}/unarchive (chat_v2.py:151-159). */
export function unarchiveChat(sid: string): Promise<{ session_id: string; archived: boolean }> {
  return api.post(`/api/chats/${enc(sid)}/unarchive`)
}
/** Whether the app lets this chat be archived (chat_search.js archiveButton): never the org chat,
 *  a legacy import, or one already filed under another node. */
export function canArchive(s: Pick<ChatSessionOut, 'kind' | 'filed_under'>): boolean {
  return s.kind !== 'org' && s.kind !== 'legacy' && !s.filed_under
}

/* ---------------- attachments (chat_search.js checkFile, chat_v2.py:226-238) ---------------- */

/** GET /api/chats/{sid}/attachments response (chat_v2.py:226-238; chat_models.py:27-33 AttachmentRef). */
export interface AttachmentRef {
  id: string
  name: string
  kind: 'image' | 'pdf' | 'text'
  size: number
}

/** The attachment limits the owner sees (connectors/attachments.py `limits()`, GET
 *  /api/chats/attachment-limits, chat_v2.py:137-139). Shipped defaults match the server (D440). */
export interface AttachmentLimits {
  max_files: number
  max_bytes: number
}
export const ATTACHMENT_DEFAULTS: AttachmentLimits = { max_files: 10, max_bytes: 20 * 1024 * 1024 }

/** GET /api/chats/attachment-limits — the server's own lists, so the UI cannot drift (D440). */
export function fetchAttachmentLimits(): Promise<AttachmentLimits & Record<string, unknown>> {
  return api.get(`/api/chats/attachment-limits`)
}

/** POST /api/chats/{sid}/attachments {name, content_b64} -> AttachmentRef (chat_v2.py:226-238).
 *  The file is base64'd client-side; the store keys it by its sha256 content hash. */
export function uploadAttachment(sid: string, name: string, contentB64: string): Promise<AttachmentRef> {
  return api.post<AttachmentRef>(`/api/chats/${enc(sid)}/attachments`, { name, content_b64: contentB64 })
}

/** Read a File into the base64 body the upload route wants (strips the data: URL prefix). */
export function fileToContentB64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onerror = () => reject(new Error('that file could not be read'))
    r.onload = () => {
      const res = String(r.result ?? '')
      const comma = res.indexOf(',')
      resolve(comma >= 0 ? res.slice(comma + 1) : res)
    }
    r.readAsDataURL(file)
  })
}

/* ---------------- direct 'ask the model' + stop + retry (chat_v2.py:240-326) ---------------- */

/** POST /api/chats/{sid}/direct body (DirectIn, chat_v2.py:90-98). `names` are the owner's file
 *  names in order; `client_id` makes a repeated send idempotent (D220). */
export interface DirectPost {
  text: string
  attachments?: string[]
  names?: string[]
  client_id?: string
}

/** The 202 of a started live turn (chat_v2.py:591-592) or the 200 of a duplicate (chat_v2.py:537-539). */
export interface DirectResult {
  message_id: number | null
  turn: 'started' | 'queued' | 'done'
  generation_id?: string | null
  attempt_no?: number
  client_id?: string | null
  duplicate?: boolean
  files?: unknown[]
  context?: unknown
}

/** POST /api/chats/{sid}/direct — the owner asks the chat model directly (D115). WIRED, never
 *  invoked against a live server (RULE 5/7). `mode` ('ask'|'do') rides as the `?mode=` query the
 *  AskRoute reads when DV-1 is on (chat_v2.py:264-266); omitted it is the plain 'do'. */
export function postDirect(sid: string, body: DirectPost, mode?: 'ask' | 'do'): Promise<DirectResult> {
  const qs = mode ? `?mode=${enc(mode)}` : ''
  return api.post<DirectResult>(`/api/chats/${enc(sid)}/direct${qs}`, body)
}

/** POST /api/chats/{sid}/direct/stop (chat_v2.py:290-298). Answers at once; the process stops in
 *  the background. `stopped:true` means a turn was running. */
export function stopDirect(sid: string): Promise<{ session_id: string; stopped: boolean; state?: string }> {
  return api.post(`/api/chats/${enc(sid)}/direct/stop`)
}

/** POST /api/chats/{sid}/direct/retry {message_id, client_id?} (chat_v2.py:310-325). Only the newest
 *  owner line, and only after a failed or stopped try. WIRED, never invoked against a live server. */
export function retryDirect(sid: string, messageId: number, clientId?: string): Promise<DirectResult> {
  return api.post<DirectResult>(`/api/chats/${enc(sid)}/direct/retry`, { message_id: messageId, client_id: clientId })
}

/* ---------------- per-agent chats: steer + the agents list (agent_chats.js) ---------------- */

/** POST /api/chats/{sid}/steer {text} — a note read at the agent's next call (agent_chats.py:67-96).
 *  WIRED, never invoked against a live server. */
export function postSteer(sid: string, text: string): Promise<{ message_id: number; session_id: string; applies: 'next_call' }> {
  return api.post(`/api/chats/${enc(sid)}/steer`, { text })
}

/** One of a team's agent chats (agent_chats.py:3-10, GET /api/teams/{dept}/agents). */
export interface TeamAgent {
  agent: string
  label: string
  kind: 'function' | 'step'
  title: string
  session_id: string
  node_id: string
  run_id: string | null
  task_id: string | null
  state: string
  live: boolean
  status: 'active' | 'archived'
  own: { provider?: string | null; model?: string | null; effort?: Effort | null } | null
  run_pick?: unknown
  effective: { provider?: string; model?: string; effort?: Effort; source?: string }
  usage: {
    calls: number
    usd: number
    tokens_in: number
    tokens_out: number
    by_purpose: Record<string, { calls: number; usd: number }>
  }
  last_at: string | null
}

/** GET /api/teams/{dept}/agents?run= — the team's function + step chats for one run. */
export function fetchTeamAgents(deptId: string, runId?: string): Promise<TeamAgent[]> {
  const qs = runId ? `?run=${enc(runId)}` : ''
  return api.get<TeamAgent[]>(`/api/teams/${enc(deptId)}/agents${qs}`)
}

/** GET /api/chats?node_id=&include=archived — every session of a node (chat.py:57-64). The switcher
 *  and node drawer use this to resolve a node's team/division/function chats. */
export function fetchNodeSessions(nodeId: string, includeArchived = false): Promise<ChatSessionOut[]> {
  const inc = includeArchived ? '&include=archived' : ''
  return api.get<ChatSessionOut[]>(`/api/chats?node_id=${enc(nodeId)}${inc}`)
}

/** GET /api/chats — every active chat session (chat.py:57-64; no node_id). The switcher tab strip
 *  lists the org chat and each team/division chat. `include=archived` adds the archived ones. */
export function fetchChats(includeArchived = false): Promise<ChatSessionOut[]> {
  return api.get<ChatSessionOut[]>(`/api/chats${includeArchived ? '?include=archived' : ''}`)
}

/* ---------------- a fuller stored-message mapper (keeps blocks/turn/attempt the live view needs) ---------------- */

export function mapChatMessageFull(m: ChatMessageFull): ThreadMessage & {
  blocks?: ChatBlock[]
  attempt?: number
  turn?: number
  superseded?: boolean
  via?: { provider?: string; model?: string } | null
  ordered?: boolean
  attachments?: Array<Record<string, unknown>>
  state?: ChatMessageOut['state']
  card?: ChatCard | null
  pause?: string | null
} {
  return {
    id: `m-${m.id}`,
    role: m.role,
    who: m.who,
    text: m.text,
    kind: m.kind,
    at: m.at,
    blocks: m.blocks,
    attempt: m.attempt,
    turn: m.turn,
    superseded: m.superseded,
    via: m.via,
    ordered: m.ordered,
    attachments: m.attachments,
    state: m.state,
    card: m.card == null ? null : parseCard(m.card),
    pause: m.pause,
  }
}
