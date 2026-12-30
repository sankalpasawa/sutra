import { plainMessage } from '../lib/addressed'
import { api } from './client'
import { parseBudget } from './engineSettings'
import { answerApproval, systemCheck, systemSkip } from './project'
import type { ApprovalDecision } from './project'
import type { TaskOut } from './startFrom'

/** Attention: what waits for the owner, what happened to the teams lately, and the answers.
 *
 *    GET  /api/needs-you                              the open questions and approvals, oldest first (chats.py `needs_you`)
 *    GET  /api/heads-up                               runs that stopped, went quiet or finished in the last day (headsup.py)
 *    POST /api/chats/{sid}/messages                   {text, answers}: the question a team asked, in its chat; {text, choice}: a change of the Agent Org
 *    POST /api/projects/{id}/approvals/{approval}     {decision}: a permission that a project asks for
 *    POST /api/projects/{id}/system/{item}/check|skip a permission of the computer
 *    POST /api/tasks/{id}/retry                       a stopped run once more, from the start
 *
 *  An answer lets a run go on, so it is sent by the owner's press and by nothing else; tests stub fetch. */

/* ----------------------------- needs-you ---------------------------------- */

/** The three shapes GET /api/needs-you returns (NeedsYouOut.kind, models.py). A `question` is a
 *  team's own open question; `approval` is a pending chart change; `node_approval`
 *  is an open question of a multi-agent project (D317). */
export type NeedsYouKind = 'question' | 'approval' | 'node_approval'

/** One row of GET /api/needs-you, mapped from NeedsYouOut (models.py). */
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
  /** The teams that go on with the answer to it. */
  depts?: string[]
  /** The project of the run that asks a `question`; absent when it is a run of its own. */
  projectId?: string
}

/** `about` is what is asked (tier, scope, review, system, ...); `item` names the permission of the computer when it is about one. */
export interface ProjectApproval {
  projectId: string
  title: string
  approvalId: string
  about: string
  item: string
  /** The team whose step asks; '' when it is asked for the whole project. */
  step: string
  /** Without an answer until then it is a no, and the whole project stops; with `late` only the steps that need it are left out. */
  until: string
  late: boolean
}

/** One project an approval would start: the change's ref and the name it suggests
 *  (ProposedAdd, models.py). */
export interface ProposedAdd {
  ref: string
  name: string
}

/** Wire shape of NeedsYouOut (models.py); extra keys ignored. */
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
  approval?: { project_id?: string; title?: string; approval_id?: string; about?: string; item?: string; step?: string; until?: string; late?: boolean; depts?: string[] } | null
  project_id?: string
}

const NEEDS_KINDS: NeedsYouKind[] = ['question', 'approval', 'node_approval']

/** One row of the wire as the page reads it. An unknown kind reads as a question; `adds` keeps only entries with a ref and a name. */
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
    waitingS: typeof r.waiting_s === 'number' ? r.waiting_s : null,
    stale: Boolean(r.stale),
    changeId: r.change_id ?? null,
    ...(adds.length > 0 ? { adds } : {}),
    ...(r.approval?.project_id && r.approval.approval_id
      ? { approval: { projectId: r.approval.project_id, title: r.approval.title ?? '', approvalId: r.approval.approval_id, about: r.approval.about ?? '', item: r.approval.item ?? '', step: r.approval.step ?? '', until: r.approval.until ?? '', late: r.approval.late === true } }
      : {}),
    ...(r.approval?.depts?.length ? { depts: r.approval.depts } : {}),
    ...(r.project_id ? { projectId: r.project_id } : {}),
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
export const questionBody = (text: string): string => plainMessage(withoutOptions(text ?? '')).trim() || plainMessage(text ?? '').trim()

/** The words before the choices; '' when there is nothing but choices. */
export function withoutOptions(text: string): string {
  const lines = text.trimEnd().split('\n')
  let end = lines.length
  while (end > 0 && OPTION_LINE.test(lines[end - 1]!)) end -= 1
  return lines.slice(0, end).join('\n')
}

/** The choices that a question ends with, as the engine wrote them, without their numbers. */
export function questionOptions(text: string): string[] {
  const lines = (text ?? '').trimEnd().split('\n')
  const first = lines.length - [...lines].reverse().findIndex((l) => !OPTION_LINE.test(l))
  return lines.some((l) => !OPTION_LINE.test(l)) ? lines.slice(first).map((l) => l.replace(OPTION_LINE, '').trim()) : []
}

/* ------------------------------ heads-up ---------------------------------- */

/** The three heads-up rows (HeadsUpOut.kind, headsup.py): a `problem` (crashed / stopped on its
 *  own), a `quiet` team, or `finished` work. */
export type HeadsUpKind = 'problem' | 'quiet' | 'finished'
export type HeadsUpTone = 'err' | 'stop' | 'warn' | 'ok'

/** One row of GET /api/heads-up, mapped from HeadsUpOut (headsup.py). */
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
  /** what it had asked you when it ended, and nobody had answered; '' when nothing. */
  asked: string
}

/** Wire shape of HeadsUpOut (headsup.py); `project_id` omitted when absent. */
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
  asked?: string
}

const HEADS_KINDS: HeadsUpKind[] = ['problem', 'quiet', 'finished']
const HEADS_TONES: HeadsUpTone[] = ['err', 'stop', 'warn', 'ok']

/** Pure: one HeadsUpOut row -> a HeadsUpRow. */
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
    asked: String(r.asked ?? ''),
  }
}

const APP_CLOSED = /^the app was closed/i
/** The run ended because the app was closed, and the owner did not stop it. */
export const byClosedApp = (row: Pick<HeadsUpRow, 'outcome' | 'text'>): boolean => APP_CLOSED.test(row.outcome) || /when the app closed$/.test(row.text)
/** Its question had no answer when the app was closed: it still waits for one, and asks again as soon as it goes on. */
export const askedBefore = (row: HeadsUpRow): boolean => row.kind === 'problem' && row.asked !== '' && row.retry && byClosedApp(row)

/** GET /api/heads-up (read -> no token). Problems first, then quiet, then finished. */
export async function fetchHeadsUp(): Promise<HeadsUpRow[]> {
  const rows = await api.get<HeadsUpOut[]>('/api/heads-up')
  return (Array.isArray(rows) ? rows : []).map(mapHeadsUp)
}

/* ------------------------------- writes ----------------------------------- */

/** The words that choose the i-th option of a question; the server counts from 1. */
export const optionText = (index: number): string => `Option ${index + 1}`

/** Answers a team's question in its chat: `text` is `optionText(i)` for an option, or the owner's own words. It names the question, so the server takes
 *  it for that one, still open, or refuses it: a page that is behind never says yes to another question. */
export async function answerQuestion({ sessionId, messageId }: Pick<NeedsYouItem, 'sessionId' | 'messageId'>, text: string): Promise<void> {
  await api.post(`/api/chats/${encodeURIComponent(sessionId)}/messages`, { text, answers: messageId })
}

/** Answers an approval with one of its options, on the route that takes it: a project's permission has its own, a change of the Agent Org is a
 *  choice in the company's chat. It gives back how the project stands now, '' when no project was asked for. */
export async function decide(item: Pick<NeedsYouItem, 'sessionId' | 'messageId' | 'approval'>, option: string): Promise<string> {
  const a = item.approval
  if (!a) {
    await api.post(`/api/chats/${encodeURIComponent(item.sessionId)}/messages`, { text: option, choice: { message_id: item.messageId, option } })
    return ''
  }
  const after = await (option === 'check_again' ? systemCheck(a.projectId, a.item) : option === 'skip' ? systemSkip(a.projectId, a.item) : answerApproval(a.projectId, a.approvalId, option as ApprovalDecision))
  return after?.project?.status ?? ''
}

/** The work of a stopped run once more, from the start: the same words, budget and files. */
export const retryTask = (taskId: string): Promise<TaskOut> => api.post<TaskOut>(`/api/tasks/${encodeURIComponent(taskId)}/retry`)

/* ------------------------- D423: the dollar raise ------------------------- */

/** The dollars that a yes adds, from the mark the engine writes; null when the question is not about money. */
export function raiseFromText(text: string): number | null {
  const found = /\[adds \$([\d,]+(?:\.\d{1,2})?)\]/.exec(String(text ?? ''))
  return found ? parseBudget(found[1]) : null
}

/** True when the run already stopped at its budget; otherwise it only comes near. */
export const raiseStopped = (text: string): boolean => /\bRaise budget by \$/.test(String(text ?? ''))

/** The words the engine reads an amount from. */
export const raiseAnswer = (usd: number): string => `Add $${usd} and keep going`

/** An option without the engine's "[adds $Z]" mark. Only for reading: the answer posts the option as it came. */
export const optionLabel = (label: string): string => String(label ?? '').replace(/ \[adds [^\]]*\]$/, '')

/** One button of a needs-you card: the words the answer posts, and the words the owner reads. */
export interface CardOption {
  send: string
  label: string
}

/** What can be chosen. An approval without options of its own still has a yes and a no; a question without options is answered in words. */
export function cardOptions(item: Pick<NeedsYouItem, 'kind' | 'options'>): CardOption[] {
  if (item.options.length > 0) return item.options.map((o) => ({ send: o, label: optionLabel(o) }))
  if (item.kind === 'question') return []
  return [
    { send: 'Yes', label: 'Approve' },
    { send: 'No', label: 'Not now' },
  ]
}
