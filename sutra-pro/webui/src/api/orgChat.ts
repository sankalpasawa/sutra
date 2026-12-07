/** Org-level chat — the persistent "cs_org" conversation shown on Home.
 *
 *  Parity with the old desktop Home (home.html #schat / #smsgs / #sprog, home.js): one
 *  running thread with the chat agent, its streaming reply, and a progress phase. The new
 *  StartScreen keeps its one-shot "What should we make next?" composer (that POSTs to
 *  /api/projects and navigates away); the ongoing conversation sits beside it.
 *
 *  The conversation itself is the app's ONE chat component — Start mounts
 *  <LiveChat variant="org" sid={ORG_SESSION_ID}> (useLiveChat does the reads, the SSE stream and
 *  the sends). The org-only parts live here: the session id, the phase labels, and the write
 *  that carries what the org route alone takes (the composer's files, dollars and output type). The second stack this module once fed
 *  (hooks/useOrgChat.ts + screens/start/OrgChat.tsx) is gone.
 *
 *  Nothing here invents an endpoint or a field — the wire is the chat routes, scoped to the
 *  single org session id:
 *    GET  /api/chats/cs_org             -> ChatSessionOut   (sutra_app/orchestrator/api/chat.py:66-68; models.py:205-224; `phase` 218, org only)
 *    GET  /api/chats/cs_org/messages    -> MessagePage      (oldest first; chat.py:70-78; MessagePage chat.py:32-34; ChatMessageOut models.py:495-520)
 *    POST /api/chats/cs_org/messages {text} -> 202 Accepted {message_id, turn}  (agent.py:78-93; ChatPost models.py:565-577; Accepted models.py:587-589)
 *
 *  The session id equals the backend constant ORG_SESSION_ID (sutra_app/orchestrator/ids.py:27).
 *
 *  RULE 7: the write (sendOrgMessage) is WIRED here and from the composer but NEVER invoked
 *  against a live server — it spends the owner's model quota. The tests exercise it with a
 *  stubbed fetch only; nothing in the app calls it except the owner pressing send at runtime.
 */
import { api } from './client'
import type { ChatSessionOut, SendResult } from './chat'
import type { FileCarry } from './attachments'
import { decideBody } from './startDecide'
import { outputBody } from './output'

/** The org conversation's session id — the single, app-wide chat with the chat agent.
 *  Mirrors the backend constant ORG_SESSION_ID (ids.py:27). */
export const ORG_SESSION_ID = 'cs_org'

/** The org conversation's progress phase (models.py:218 — the org chat only). The old Home
 *  showed this as a progress strip (#sprog); <LiveChat variant="org"> draws it as the header
 *  chip. It is absent until the agent reports one. */
export type OrgChatPhase = NonNullable<ChatSessionOut['phase']>

/** The plain-English label for each phase (what the Home strip reads). */
export const ORG_PHASE_LABEL: Record<OrgChatPhase, string> = {
  reading: 'Reading',
  planning: 'Planning',
  building: 'Building',
  working: 'Working',
  ready: 'Ready',
}

/* ---------------- write (WIRED, never invoked against a live server — RULE 7) ---------------- */

/** POST /api/chats/cs_org/messages {text, files?, usd_budget?, output?} — send the owner's line to the chat
 *  agent. The box's files ride along as `[{id, name}]` (D451, ChatPost.files, models.py:577); the
 *  planner reads them and hands them to each task it makes.
 *
 *  `usd` is the Budget chip's dollars for THIS request only (D423, ChatPost.usd_budget
 *  models.py:574-579; the route takes it for a new request in the org chat only, agent.py:86-88) —
 *  exactly what the old front door sent (home.js:683, sendFront :1035). null leaves the key out, so
 *  the team's own budget applies.
 *
 *  `output` is the output type the owner picked on the Start screen (D517, ChatPost.output): the planner gives
 *  it to EVERY step the request fans out to, as it does the budget. Only a real type goes (outputBody): null
 *  and `auto` leave the key out. `decide` is the composer's Decide for me switch (ChatPost.decide_for_me): `true` rides the request, anything else
 *  leaves the key out. */
export function sendOrgMessage(
  text: string,
  files: FileCarry[] = [],
  usd: number | null = null,
  output: string | null = null,
  decide: boolean | null = null,
): Promise<SendResult> {
  const body: { text: string; files?: FileCarry[]; usd_budget?: number; output?: string; decide_for_me?: true } = { text }
  if (files.length > 0) body.files = files
  if (usd !== null) body.usd_budget = usd
  Object.assign(body, outputBody(output), decideBody(decide))
  return api.post<SendResult>(`/api/chats/${ORG_SESSION_ID}/messages`, body)
}
