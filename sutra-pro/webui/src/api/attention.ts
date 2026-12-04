import { api } from './client'

/* ============================================================================
 * Attention — the owner's front door: what waits for them (needs-you), what
 * happened to the teams lately (heads-up), and answering a card in place.
 *
 * Backend (all under prefix /api):
 *   GET  /api/needs-you                     sutra_app/orchestrator/api/chat.py:80-84
 *        -> NeedsYouOut[]                    model  sutra_app/orchestrator/models.py:707-728
 *                                            built  sutra_app/orchestrator/chats.py:406-440
 *   GET  /api/heads-up                       sutra_app/orchestrator/api/chat.py:85-89
 *        -> HeadsUpOut[]                      model+logic sutra_app/orchestrator/headsup.py:44-66, 87-101
 *   POST /api/chats/{sid}/messages           sutra_app/orchestrator/api/agent.py:78-93
 *        {text, choice?}                      body ChatPost      models.py:565-577
 *                                             choice ChatChoice  models.py:553-555
 *   POST /api/tasks/{id}/retry               sutra_app/orchestrator/api/tasks.py:156 (doc :12)
 *
 * A needs-you item is answered in place through the chat it belongs to — the exact
 * path the old front door used (home.js answerFront / decideFront): a team question
 * is delivered to that team's chat, a card is answered with a choice reply in its
 * chat. The owner never has to leave Attention. `session_id` is on every item; the
 * backend resolves the rest. These POSTs RESUME a run / start a task, so they are
 * never called against a live server here (see the screen + RULE 7); tests stub fetch.
 * ========================================================================== */

/* ----------------------------- needs-you ---------------------------------- */

/** The three shapes GET /api/needs-you returns (models.py:710). A `question` is a
 *  team's own open question; `approval` is a pending chart change; `node_approval`
 *  is an open question of a multi-agent project (D317). */
export type NeedsYouKind = 'question' | 'approval' | 'node_approval'

/** One row of GET /api/needs-you, mapped from NeedsYouOut (models.py:707-728). */
export interface NeedsYouItem {
  /** chat_messages id — the card/question this answers. */
  messageId: number
  /** the chat the answer is posted to (always present). */
  sessionId: string
  kind: NeedsYouKind
  /** the team/department node (questions only; null on approvals). */
  deptId: string | null
  /** the team's display name, falling back to its id. */
  deptName: string
  /** the question / card text, verbatim; option lines are stripped for display. */
  text: string
  /** the answer options, in order (button i answers with "Option {i+1}"). */
  options: string[]
  askedAt: string
  /** how long it has waited, in seconds (the server's clock), or null. */
  waitingS: number | null
  /** waited past 24h. */
  stale: boolean
  /** an approval's chart change (approvals only). */
  changeId: string | null
}

/** Wire shape of NeedsYouOut (models.py:707-728); extra keys ignored. */
interface NeedsYouOut {
  message_id: number
  session_id: string
  kind: string
  dept_id?: string | null
  dept_name?: string
  text?: string
  options?: string[]
  asked_at?: string
  waiting_s?: number | null
  stale?: boolean
  change_id?: string | null
}

const NEEDS_KINDS: NeedsYouKind[] = ['question', 'approval', 'node_approval']

/** Pure: one NeedsYouOut row -> a NeedsYouItem. Faithful to models.py:707-728 —
 *  no invented fields, unknown kinds fall back to 'question'. */
export function mapNeedsYou(r: NeedsYouOut): NeedsYouItem {
  const kind = (NEEDS_KINDS as string[]).includes(r.kind) ? (r.kind as NeedsYouKind) : 'question'
  return {
    messageId: Number(r.message_id),
    sessionId: String(r.session_id ?? ''),
    kind,
    deptId: r.dept_id ?? null,
    deptName: String(r.dept_name ?? r.dept_id ?? ''),
    text: String(r.text ?? ''),
    options: Array.isArray(r.options) ? r.options.map(String) : [],
    askedAt: String(r.asked_at ?? ''),
    waitingS: typeof r.waiting_s === 'number' ? r.waiting_s : null,
    stale: Boolean(r.stale),
    changeId: r.change_id ?? null,
  }
}

/** GET /api/needs-you (read -> no token). Oldest first, as the backend sorts it. */
export async function fetchNeedsYou(): Promise<NeedsYouItem[]> {
  const rows = await api.get<NeedsYouOut[]>('/api/needs-you')
  return (Array.isArray(rows) ? rows : []).map(mapNeedsYou)
}

const OPTION_LINE = /^\s*Option\s+\d+\s*[:).\-]/i

/** The question as the owner reads it: the trailing run of "Option N: ..." lines is
 *  the buttons (chats.py trailing_options, D401), so it is dropped from the body. */
export function questionBody(text: string): string {
  const lines = (text ?? '').replace(/\s+$/, '').split('\n')
  let end = lines.length
  while (end > 0 && OPTION_LINE.test(lines[end - 1])) end -= 1
  return lines.slice(0, end).join('\n').trim() || (text ?? '').trim()
}

/* ------------------------------ heads-up ---------------------------------- */

/** The three heads-up rows (headsup.py:45): a `problem` (crashed / stopped on its
 *  own), a `quiet` team, or `finished` work. */
export type HeadsUpKind = 'problem' | 'quiet' | 'finished'
export type HeadsUpTone = 'err' | 'stop' | 'warn' | 'ok'

/** One row of GET /api/heads-up, mapped from HeadsUpOut (headsup.py:44-66). */
export interface HeadsUpRow {
  kind: HeadsUpKind
  tone: HeadsUpTone
  taskId: string
  deptId: string
  deptName: string
  title: string
  status: string
  /** the row's sentence, from a fixed template. */
  text: string
  /** the task's own ending words, clipped (may be ''). */
  outcome: string
  /** when it ended (quiet: its last sign of life). */
  at: string
  /** seconds since `at`. */
  sinceS: number
  /** Try again is offered (problems and done-with-open-items). */
  retry: boolean
  /** the project this task is a step of (nodes on), else null — opens its page. */
  projectId: string | null
}

/** Wire shape of HeadsUpOut (headsup.py:44-66); `project_id` omitted when absent. */
interface HeadsUpOut {
  kind: string
  tone: string
  task_id: string
  dept_id: string
  dept_name?: string
  title?: string
  status?: string
  text?: string
  outcome?: string
  at?: string
  since_s?: number
  retry?: boolean
  project_id?: string
}

const HEADS_KINDS: HeadsUpKind[] = ['problem', 'quiet', 'finished']
const HEADS_TONES: HeadsUpTone[] = ['err', 'stop', 'warn', 'ok']

/** Pure: one HeadsUpOut row -> a HeadsUpRow. Faithful to headsup.py:44-66. */
export function mapHeadsUp(r: HeadsUpOut): HeadsUpRow {
  const kind = (HEADS_KINDS as string[]).includes(r.kind) ? (r.kind as HeadsUpKind) : 'finished'
  const tone = (HEADS_TONES as string[]).includes(r.tone) ? (r.tone as HeadsUpTone) : 'ok'
  return {
    kind,
    tone,
    taskId: String(r.task_id ?? ''),
    deptId: String(r.dept_id ?? ''),
    deptName: String(r.dept_name ?? r.dept_id ?? ''),
    title: String(r.title ?? ''),
    status: String(r.status ?? ''),
    text: String(r.text ?? ''),
    outcome: String(r.outcome ?? ''),
    at: String(r.at ?? ''),
    sinceS: typeof r.since_s === 'number' ? r.since_s : 0,
    retry: Boolean(r.retry),
    projectId: typeof r.project_id === 'string' ? r.project_id : null,
  }
}

/** GET /api/heads-up (read -> no token). Problems first, then quiet, then finished. */
export async function fetchHeadsUp(): Promise<HeadsUpRow[]> {
  const rows = await api.get<HeadsUpOut[]>('/api/heads-up')
  return (Array.isArray(rows) ? rows : []).map(mapHeadsUp)
}

/* ------------------------------- writes ----------------------------------- */
/* All three RESUME a run / start a task. RULE 7: never invoked against a live
 * server (the screen is the only caller and it is read-only in that sense);
 * tests call them with a stubbed fetch only. */

/** The 1-based label the backend expects for the i-th option button (home.js
 *  answerFront: "Option " + (i+1); chats.py numbers options from 1). */
export const optionText = (index: number): string => `Option ${index + 1}`

/** Answer a team's question in place: POST /api/chats/{sid}/messages {text}
 *  (agent.py:78-93 -> TaskService.deliver). `text` is `optionText(i)` for an
 *  option button, or the owner's typed reply for a free-text question. */
export async function answerQuestion(sessionId: string, text: string): Promise<void> {
  await api.post(`/api/chats/${encodeURIComponent(sessionId)}/messages`, { text })
}

/** The fixed org (root) chat session id (models.py:1206). Every org-level decision — a
 *  chart approval and a multi-agent project's node_approval — is answered here, the way the
 *  old front door did (home.js send → cs_org): a choice posted to a department's own node
 *  session routes to TaskService.deliver, which has no choice parameter and drops it. */
export const ORG_SESSION = 'cs_org'

/** The session a card's decision must be posted to: the org session for a node_approval
 *  (its own `session_id` is a node session that would silently drop the choice), otherwise
 *  the session the card names (a chart approval already carries cs_org). */
export function decideSession(item: { kind: NeedsYouKind; sessionId: string }): string {
  return item.kind === 'node_approval' ? ORG_SESSION : item.sessionId
}

/** Decide a card (approval / node_approval) in place by its option label: a choice
 *  reply in its chat — POST /api/chats/{sid}/messages {text, choice:{message_id,
 *  option}} (ChatPost.choice = ChatChoice, models.py:553-555, 567). ChatChoice.option
 *  takes the option's id or its label text. Pass decideSession(item) as the session. */
export async function decideCard(sessionId: string, messageId: number, option: string): Promise<void> {
  await api.post(`/api/chats/${encodeURIComponent(sessionId)}/messages`, {
    text: option,
    choice: { message_id: messageId, option },
  })
}

/** Heads-up "Try again": POST /api/tasks/{id}/retry (tasks.py:156) — a fresh task
 *  whose parent is this one. */
export async function retryTask(taskId: string): Promise<void> {
  await api.post(`/api/tasks/${encodeURIComponent(taskId)}/retry`)
}

/* ---------------------------- presentation -------------------------------- */

/** "4m", "2h", "3d" from seconds — the waited/since label (headsup.py age_words,
 *  home.js ageWords). Null/negative -> ''. */
export function waitedWords(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return ''
  if (seconds < 60) return 'just now'
  const m = Math.floor(seconds / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}
