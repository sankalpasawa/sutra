import { plainMessage } from '../lib/addressed'
import { api } from './client'
import { parseBudget } from './engineSettings'
import { answerApproval, systemCheck, systemSkip } from './project'
import type { ApprovalDecision } from './project'

/** Attention: what waits for the owner, what happened to the teams lately, and the answers.
 *
 *    GET  /api/needs-you                              the open questions and approvals, oldest first (chats.py `needs_you`)
 *    GET  /api/heads-up                               runs that stopped, went quiet or finished in the last day (headsup.py)
 *    POST /api/chats/{sid}/messages                   {text, choice?}: a question is answered in its team's chat, a change of the Agent Org by a choice
 *    POST /api/projects/{id}/approvals/{approval}     {decision}: a permission that a project asks for
 *    POST /api/projects/{id}/system/{item}/check|skip a permission of the computer
 *    POST /api/tasks/{id}/retry                       a stopped run once more, from the start
 *
 *  An answer lets a run go on, so it is sent by the owner's press and by nothing else; tests stub fetch. */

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
  /** The projects a yes would start; absent when it starts none. */
  adds?: ProposedAdd[]
  /** The project and the permission behind a `node_approval`. */
  approval?: ProjectApproval
}

/** `about` is what is asked (tier, scope, review, system, ...); `item` names the permission of the computer when it is about one. */
export interface ProjectApproval {
  projectId: string
  title: string
  approvalId: string
  about: string
  item: string
}

/** One project an approval would start: the change's ref and the name it suggests
 *  (ProposedAdd, models.py:287-290). */
export interface ProposedAdd {
  ref: string
  name: string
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
  adds?: Array<{ ref?: string; name?: string }>
  approval?: { project_id?: string; title?: string; approval_id?: string; about?: string; item?: string } | null
}

const NEEDS_KINDS: NeedsYouKind[] = ['question', 'approval', 'node_approval']

/** Pure: one NeedsYouOut row -> a NeedsYouItem. Faithful to models.py:707-728 —
 *  no invented fields, unknown kinds fall back to 'question'. `adds` keeps only entries with both
 *  a ref and a name (front_door.js addOf) and, like the wire (models.py:721-727), the key is left
 *  out when there are none. */
export function mapNeedsYou(r: NeedsYouOut): NeedsYouItem {
  const kind = (NEEDS_KINDS as string[]).includes(r.kind) ? (r.kind as NeedsYouKind) : 'question'
  const adds = (Array.isArray(r.adds) ? r.adds : [])
    .map((a) => ({ ref: String(a?.ref ?? '').trim(), name: String(a?.name ?? '').trim() }))
    .filter((a) => a.ref !== '' && a.name !== '')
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
    ...(adds.length > 0 ? { adds } : {}),
    ...(r.approval?.project_id && r.approval.approval_id
      ? { approval: { projectId: r.approval.project_id, title: r.approval.title ?? '', approvalId: r.approval.approval_id, about: r.approval.about ?? '', item: r.approval.item ?? '' } }
      : {}),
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
  return plainMessage(lines.slice(0, end).join('\n')).trim() || plainMessage(text ?? '').trim()
}

/** The choices that a question ends with, as the engine wrote them, without their numbers. */
export function questionOptions(text: string): string[] {
  const lines = (text ?? '').trimEnd().split('\n')
  const first = lines.length - [...lines].reverse().findIndex((l) => !OPTION_LINE.test(l))
  return lines.some((l) => !OPTION_LINE.test(l)) ? lines.slice(first).map((l) => l.replace(OPTION_LINE, '').trim()) : []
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

/** The 1-based label the backend expects for the i-th option button (home.js
 *  answerFront: "Option " + (i+1); chats.py numbers options from 1). */
export const optionText = (index: number): string => `Option ${index + 1}`

/** Answer a team's question in place: POST /api/chats/{sid}/messages {text}
 *  (agent.py:78-93 -> TaskService.deliver). `text` is `optionText(i)` for an
 *  option button, or the owner's typed reply for a free-text question. */
export async function answerQuestion(sessionId: string, text: string): Promise<void> {
  await api.post(`/api/chats/${encodeURIComponent(sessionId)}/messages`, { text })
}

/** Answers an approval with one of its options, on the route that takes it: a project's permission has its own, a change of the Agent Org is a
 *  choice in the company's chat. */
export async function decide(item: Pick<NeedsYouItem, 'sessionId' | 'messageId' | 'approval'>, option: string): Promise<void> {
  const a = item.approval
  if (!a) await api.post(`/api/chats/${encodeURIComponent(item.sessionId)}/messages`, { text: option, choice: { message_id: item.messageId, option } })
  else if (option === 'check_again') await systemCheck(a.projectId, a.item)
  else if (option === 'skip') await systemSkip(a.projectId, a.item)
  else await answerApproval(a.projectId, a.approvalId, option as ApprovalDecision)
}

/** Heads-up "Try again": POST /api/tasks/{id}/retry (tasks.py:156) — a fresh task
 *  whose parent is this one. */
export async function retryTask(taskId: string): Promise<void> {
  await api.post(`/api/tasks/${encodeURIComponent(taskId)}/retry`)
}

/* ------------------------- D423: the dollar raise ------------------------- */

/** The "[adds $Z]" tail the engine writes on a budget question's continue option
 *  (j2.py:2658) — the raise it suggests, in dollars. Null when the question is not
 *  about money. The pure twin of budget_chip.js raiseFromText. */
export function raiseFromText(text: string): number | null {
  const found = /\[adds \$([\d,]+(?:\.\d{1,2})?)\]/.exec(String(text ?? ''))
  return found ? parseBudget(found[1]) : null
}

/** True when the run is STOPPED at its budget (D467): its question reads "Raise budget
 *  by $X…", so the button says "Raise budget" instead of "Add and keep going"
 *  (front_door.js:196; the question's words j2.py:5506). */
export const raiseStopped = (text: string): boolean => /\bRaise budget by \$/.test(String(text ?? ''))

/** What a typed raise answers with — the exact words code reads back (j2.py:108
 *  `USD_RAISE_TEXT`, j2.py:5513-5516 `_budget_answer` → `stated_usd`), as the old card
 *  sent them (home.js:1097-1102 "Add $" + n + " and keep going"). */
export const raiseAnswer = (usd: number): string => `Add $${usd} and keep going`

/** An option as the owner reads it: the engine's "[adds $Z]" tail is its own bookkeeping,
 *  not words for the owner (front_door.js:142). Display only — the label a decision posts
 *  stays the one the wire gave. */
export const optionLabel = (label: string): string => String(label ?? '').replace(/ \[adds [^\]]*\]$/, '')

/** One button of a needs-you card: the words the answer posts, and the words the owner reads. */
export interface CardOption {
  send: string
  label: string
}

/** The buttons a needs-you card draws. Normally one per option the wire gave (read without the
 *  engine's "[adds $Z]" bookkeeping). A CARD with no options of its own — an approval whose
 *  `options` list came back empty — still offers the default yes/no the old front door drew:
 *  "Approve" and "Not now", answering with the words "Yes" and "No"
 *  (front_door.js:168-170, :175-178). Without this a card has nothing to press at all. A plain
 *  question with no options keeps none: it is answered in the reply box. */
export function cardOptions(item: Pick<NeedsYouItem, 'kind' | 'options'>): CardOption[] {
  if (item.options.length > 0) return item.options.map((o) => ({ send: o, label: optionLabel(o) }))
  if (item.kind === 'question') return []
  return [
    { send: 'Yes', label: 'Approve' },
    { send: 'No', label: 'Not now' },
  ]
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
