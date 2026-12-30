/** chatCards.ts — a stored chat message's `card`, read defensively.
 *
 *  A card message (`kind: "card"`) carries a ChatCard and no text (orchestrator/records.py:86-87,112-115). The wire
 *  shapes are the Pydantic models in orchestrator/models.py (named per type below). The page never trusts them: the
 *  value is whatever the store held, so every string passes through `plain()` (a non-string is '', never
 *  "[object Object]"), every list through `list()`, every count through `count()`. `parseCard` never throws.
 *
 *  Cards are read-only summaries. Answering stays on the Attention screen; a card never writes.
 *
 *  A card with no usable `type` is nothing (`null`: the message holds nothing to draw). A card of a type this build does
 *  not know is `{type: 'other'}`: it is drawn as a muted "Card (<type>)" line, so a newer server never shows a blank bubble.
 */

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** A string field: the string itself, or '' for anything else (a number, an object, undefined). Never `String(v)`. */
export function plain(v: unknown): string {
  return typeof v === 'string' ? v : ''
}
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const strings = (v: unknown): string[] => list(v).map(plain).filter((s) => s.trim() !== '')
/** Options are `{id, label}` (approval, choice) or plain strings (needs_you, node_approval): the words the owner reads. */
const labels = (v: unknown): string[] =>
  list(v)
    .map((o) => (isObj(o) ? plain(o.label) || plain(o.id) : plain(o)))
    .filter((s) => s.trim() !== '')
const rec = (v: unknown): Record<string, unknown> => (isObj(v) ? v : {})

interface TaskCardView {
  type: 'task'
  taskId: string
  deptId: string
  deptName: string
  title: string
  status: string
  projectId: string
}
interface DoneCardView {
  type: 'done'
  taskId: string
  deptId: string
  deptName: string
  title: string
  status: string
  outcome: string
  projectId: string
}
interface TeamChatCardView {
  type: 'team_chat'
  name: string
  about: 'started' | 'question'
  sessionId: string
}
interface NeedsYouCardView {
  type: 'needs_you'
  deptName: string
  text: string
  options: string[]
}
interface ApprovalCardView {
  type: 'approval'
  question: string
  options: string[]
  impact: string[]
  adds: string[]
}
interface ChoiceCardView {
  type: 'choice'
  question: string
  options: string[]
}
interface NodeApprovalCardView {
  type: 'node_approval'
  question: string
  options: string[]
}
interface SystemPermissionCardView {
  type: 'system_permission'
  label: string
  steps: string[]
}
interface ChartChangeCardView {
  type: 'chart_change'
  summary: string
  decision: string
  added: number
  moved: number
  archived: number
  pending: boolean
}
interface DeliverableCardView {
  type: 'deliverable'
  deptId: string
  label: string
  text: string
  cut: boolean
  /** null: the host could not say what changed; an empty list is an answer (nothing changed). */
  changes: { files: Array<{ path: string; status: string }>; more: number } | null
}
interface AnswerSourcesCardView {
  type: 'answer_sources'
  /** `checked`: the server found the file, its lines and the quoted words. `why`: what it could not find. */
  sources: Array<{ path: string; start: number; end: number; quote: string; checked: boolean; why: string }>
  /** Marks past the limit that were not checked. */
  more: number
  /** How often the answer tried to change something or to reach the web. */
  tried: number
}
interface AtomCardView {
  type: 'atom'
  atomId: string
  /** opened, verify_failed, closed, refused or abandoned. */
  outcome: string
  goal: string
}
interface OtherCardView {
  type: 'other'
  name: string
}

export type ChatCard =
  | TaskCardView
  | DoneCardView
  | TeamChatCardView
  | NeedsYouCardView
  | ApprovalCardView
  | ChoiceCardView
  | NodeApprovalCardView
  | SystemPermissionCardView
  | ChartChangeCardView
  | DeliverableCardView
  | AnswerSourcesCardView
  | AtomCardView
  | OtherCardView

const MAX_TYPE_NAME = 40

/** The stored `card` (models.py ChatCard) -> the view's shape, or null when it has no usable `type`. Never throws. */
export function parseCard(raw: unknown): ChatCard | null {
  if (!isObj(raw)) return null
  const type = plain(raw.type).trim()
  if (type === '') return null
  switch (type) {
    case 'task': // TaskCard, models.py:269
      return { type, taskId: plain(raw.task_id), deptId: plain(raw.dept_id), deptName: plain(raw.dept_name), title: plain(raw.title), status: plain(raw.status), projectId: plain(raw.project_id) }
    case 'done': // DoneCard, models.py:356 — the team is named by `report.dept_id` (a top-level `dept_id` is read too)
      return {
        type,
        taskId: plain(raw.task_id),
        deptId: plain(raw.dept_id) || plain(rec(raw.report).dept_id),
        deptName: plain(raw.dept_name),
        title: plain(raw.title),
        status: plain(raw.status),
        outcome: plain(raw.outcome),
        projectId: plain(raw.project_id),
      }
    case 'team_chat': // TeamChatCard, models.py:324
      return { type, name: plain(raw.name), about: plain(raw.about) === 'question' ? 'question' : 'started', sessionId: plain(raw.session_id) }
    case 'needs_you': // NeedsYouCard, models.py:315
      return { type, deptName: plain(raw.dept_name), text: plain(raw.text), options: labels(raw.options) }
    case 'approval': // ApprovalCard, models.py:293
      return {
        type,
        question: plain(raw.question),
        options: labels(raw.options),
        impact: strings(raw.impact),
        adds: list(raw.adds)
          .map((a) => plain(rec(a).name))
          .filter((s) => s.trim() !== ''),
      }
    case 'choice': // ChoiceCard, models.py:309
      return { type, question: plain(raw.question), options: labels(raw.options) }
    case 'node_approval': // NodeApprovalCard, models.py:472
      return { type, question: plain(raw.question), options: labels(raw.options) }
    case 'system_permission': // SystemPermissionCard, models.py:806
      return { type, label: plain(raw.label) || plain(raw.item), steps: strings(raw.steps) }
    case 'chart_change': // ChartChangeCard, models.py:258
      return {
        type,
        summary: plain(raw.summary),
        decision: plain(raw.decision),
        added: list(raw.added).length,
        moved: list(raw.moved).length,
        archived: list(raw.archived).length,
        pending: raw.pending === true,
      }
    case 'deliverable': {
      // DeliverableCard, models.py:394
      const changes = isObj(raw.changes)
        ? {
            files: list(raw.changes.files)
              .map((f) => ({ path: plain(rec(f).path), status: plain(rec(f).status) }))
              .filter((f) => f.path !== ''),
            more: count(raw.changes.more),
          }
        : null
      return { type, deptId: plain(raw.dept_id), label: plain(raw.label), text: plain(raw.text), cut: raw.cut === true, changes }
    }
    case 'answer_sources': // AnswerCard, models.py:439
      return {
        type,
        sources: list(raw.sources)
          .map(rec)
          .map((s) => ({ path: plain(s.path), start: count(s.start), end: count(s.end), quote: plain(s.quote), checked: s.label === 'checked', why: plain(s.reason) }))
          .filter((s) => s.path !== ''),
        more: count(raw.more),
        tried: count(raw.tried),
      }
    case 'atom': // AtomCard, models.py:463
      return {
        type,
        atomId: plain(raw.atom_id),
        outcome: plain(raw.outcome),
        goal: plain(raw.goal) || plain(raw.label),
      }
    default:
      return { type: 'other', name: type.slice(0, MAX_TYPE_NAME) }
  }
}
