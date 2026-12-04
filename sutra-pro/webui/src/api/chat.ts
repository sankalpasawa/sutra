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
  last_message_id: number
  /** The org conversation's progress phase (models.py:218 — the org chat only; left out
   *  for every other session). The Home org thread renders it as a progress strip. */
  phase?: 'reading' | 'planning' | 'building' | 'working' | 'ready' | null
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
