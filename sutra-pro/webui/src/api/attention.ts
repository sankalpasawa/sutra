import { api } from './client'
import { parseBudget } from './engineSettings'
import { FAILED, addProjectFile, fileLine, readBase64 } from './newProject'
import type { Access } from './newProject'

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
 *
 * Two answers are not a plain reply:
 *   D423 a dollar raise — a budget question carries its suggested amount in a
 *        "[adds $Z]" tail (j2.py:2658); the owner may type their own and it rides in
 *        the answer text the engine parses (j2.py:108 USD_RAISE_TEXT).
 *   D427 a named project — an approval that would START a project is named first and
 *        the name, the owner's folder and what the team may do there ride with the real decision:
 *   POST /api/chart/changes/{change_id}/decision {approve, names:{ref: name}, folder?, access?}
 *        sutra_app/orchestrator/api/agent.py:100-107; DecisionIn agent.py:35-44;
 *        _checked_names agent.py:46-60; the card's `adds` models.py:287-290, 719,
 *        filled from the approval card in chats.py:426-433. Its answer names the project
 *        it made (ChangeResult.ids_by_ref, models.py:125), which the screen opens.
 *   D451 the files of that project then go, one by one, to
 *   POST /api/teams/{project}/files {name, content_b64}
 *        sutra_app/orchestrator/api/project_context.py:137-144 (UploadIn api/chat_v2.py:85-87).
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
  /** The projects a yes would start (D427, models.py:719) — the owner names each one first. Like
   *  the wire (models.py:721-727), the key is absent when the card starts nothing; read it through
   *  `namedAdd`, which is what the card asks. */
  adds?: ProposedAdd[]
}

/** One project an approval would start: the change's ref and the name it suggests
 *  (ProposedAdd, models.py:287-290). The owner types the real name before it is made. */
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
  }
}

/** GET /api/needs-you (read -> no token). Oldest first, as the backend sorts it. */
export async function fetchNeedsYou(): Promise<NeedsYouItem[]> {
  const rows = await api.get<NeedsYouOut[]>('/api/needs-you')
  return (Array.isArray(rows) ? rows : []).map(mapNeedsYou)
}

const OPTION_LINE = /^\s*Option\s+\d+\s*[:).\-]/i

/** The engine begins what it tells you with your address. */
const withoutYou = (text: string): string => text.replace(/^\s*@Requester\b[\s:,]*/i, '').trim()

/** The question as the owner reads it: the trailing run of "Option N: ..." lines is
 *  the buttons (chats.py trailing_options, D401), so it is dropped from the body. */
export function questionBody(text: string): string {
  const lines = (text ?? '').replace(/\s+$/, '').split('\n')
  let end = lines.length
  while (end > 0 && OPTION_LINE.test(lines[end - 1])) end -= 1
  return withoutYou(lines.slice(0, end).join('\n')) || withoutYou(text ?? '')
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

/** What the owner chose in the "Name it…" box besides the name — the same two things the old
 *  Create project box sent with a yes (create_project.js:42-51, :215, :182-194). */
export interface NamedProjectExtras {
  /** A folder of the owner's own; '' (or absent) leaves the server to make Documents/Sutra Pro/<name>. */
  folder?: string
  /** What the team may do there. Sent only with a folder, as the old box sent it; the server's own
   *  default is "edit" (DecisionIn.access, agent.py:43). */
  access?: Access | null
  /** Files the new project keeps (D451): uploaded once it exists. */
  files?: readonly File[]
}

/** The body of the decision a "Name it…" yes posts. Pure, so a test can read it without a fetch:
 *  `folder`/`access` ride only when the owner picked a folder (DecisionIn agent.py:35-44, checked in
 *  `_checked_names` agent.py:46-60 — a folder that cannot be used is the 422 `folder`). */
export function decisionBody(
  ref: string,
  name: string,
  extras: NamedProjectExtras = {},
): { approve: true; names: Record<string, string>; folder?: string; access?: Access } {
  const folder = (extras.folder ?? '').trim()
  return {
    approve: true,
    names: { [ref]: name.trim() },
    ...(folder ? { folder, access: extras.access === 'read' ? ('read' as const) : ('edit' as const) } : {}),
  }
}

/** The project a decision made for this ref: ChangeResult.ids_by_ref (models.py:125), which is what
 *  the old box opened (create_project.js:216). '' when the change named none. */
export function projectIdOf(answer: unknown, ref: string): string {
  const root = answer !== null && typeof answer === 'object' ? (answer as { ids_by_ref?: unknown }) : {}
  const ids = root.ids_by_ref !== null && typeof root.ids_by_ref === 'object' ? (root.ids_by_ref as Record<string, unknown>) : {}
  const id = ids[ref]
  return typeof id === 'string' ? id : ''
}

/** What the "Name it…" box ends with: the project the yes started, how many of its files went in,
 *  and a sentence for each that did not (the project stands either way, create_project.js:222-226). */
export interface NamedProjectOutcome {
  projectId: string
  added: number
  /** "<file>: <the server's sentence>" per file that could not be added. */
  failed: string[]
}

/** What the box says when the project was made but a file was not (create_project.js:91). */
export const filesFailedWords = (failed: readonly string[]): string =>
  `The project was made. These files could not be added: ${failed.join(' ')}`

/** D427 + D451, "Name it…": say yes to the change, name the project it starts, give it the owner's
 *  folder and what the team may do there — all in the one call the old box made —
 *  POST /api/chart/changes/{change_id}/decision {approve:true, names:{ref: name}, folder?, access?}
 *  (agent.py:100-107; the names and the folder are checked before the change waits its turn,
 *  _checked_names agent.py:46-60, so a taken name is 409 `name_taken` and a bad folder a 422
 *  `folder`). Each waiting file then goes to POST /api/teams/{project}/files
 *  (project_context.py:137-144), one by one, as create_project.js:182-194 did: a file that cannot be
 *  added does NOT undo the project, so its sentence comes back beside the project's id.
 *  This STARTS a project — RULE 7: wired here, reached only by the owner's click; tests stub fetch. */
export async function nameAndApprove(
  changeId: string,
  ref: string,
  name: string,
  extras: NamedProjectExtras = {},
): Promise<NamedProjectOutcome> {
  const answer = await api.post<unknown>(
    `/api/chart/changes/${encodeURIComponent(changeId)}/decision`,
    decisionBody(ref, name, extras),
  )
  const projectId = projectIdOf(answer, ref)
  let added = 0
  const failed: string[] = []
  for (const file of extras.files ?? []) {
    try {
      if (!projectId) throw new Error(FAILED)
      await addProjectFile(projectId, file.name, await readBase64(file))
      added += 1
    } catch (err) {
      failed.push(fileLine(file.name, err instanceof Error && err.message ? err.message : FAILED))
    }
  }
  return { projectId, added, failed }
}

/** The project an approval would start (front_door.js addOf): its first `adds` entry,
 *  with the change the decision is posted to. Null when the card starts nothing, so the
 *  card keeps its plain Approve button. */
export function namedAdd(item: NeedsYouItem): { changeId: string; ref: string; name: string } | null {
  if (item.kind !== 'approval' || !item.changeId) return null
  const add = (item.adds ?? [])[0]
  return add ? { changeId: item.changeId, ref: add.ref, name: add.name } : null
}

/** How long a project name may be (create_project.js NAME_CHARS; Name, models.py). */
export const NAME_CHARS = 80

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
