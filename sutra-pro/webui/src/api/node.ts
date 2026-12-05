/** Per-node drawer: the wire shapes, the mappers and the fetch/write calls for one
 *  graph node and its chat. Ports the old sutra_app/ui/static/js/node_panel.js +
 *  fnode_view.js into the React kit.
 *
 *  Backend (reads need no token):
 *    GET  /api/graph/nodes/{node_id}      -> NodeDetail       (sutra_app/orchestrator/api/graph.py:51)
 *    GET  /api/chats/{sid}/messages       -> {messages, next_after}  (sutra_app/orchestrator/api/chat.py:70)
 *    POST /api/chats/{sid}/messages       -> Accepted|Delivery (sutra_app/orchestrator/api/agent.py:78; token)
 *
 *  Nothing is invented: every field below is a field of a real Pydantic model
 *  (sutra_app/orchestrator/models.py). postMessage is WIRED but never called against
 *  a live server from this workstream (it spends model quota); tests stub fetch. */
import { api, ApiError } from './client'

// Every id in a URL (design 6.1); graph.py:22 and chat.py:29 use the same pattern.
const ID_PATTERN = /^[A-Za-z0-9_.:\-]{1,120}$/

// ---- the wire (sutra_app/orchestrator/models.py) -------------------------------------------------

/** NodeState — sutra_app/library/node.py:71. */
export type NodeState =
  | 'idle'
  | 'running'
  | 'waiting'
  | 'waiting_on_you'
  | 'fault'
  | 'filed'
  | 'done_unchecked'
  | 'left_open'
  | 'not_made'

/** FunctionName — sutra_app/library/types.py:34. */
export type FunctionName = 'identity' | 'adaptation' | 'priority' | 'coordination' | 'audit'

export type AtomDisplay = 'open' | 'verify_failed' | 'closed' | 'refused' | 'abandoned'

/** UsageTotals — models.py:196. */
export interface UsageTotalsWire {
  calls?: number
  usd?: number | null
  tokens_in?: number | null
  tokens_out?: number | null
}

/** FnStats — models.py:163. */
export interface FnStatsWire {
  calls?: number
  seconds?: number
  tokens_in?: number
  tokens_out?: number
  atoms_open?: number
  atoms_closed?: number
  atoms_failed?: number
  atoms_total?: number
}

/** FnDetailMeta — models.py:184 (a function node's meta: exactly these seven keys). A
 *  non-function node's meta is `{run_id}` instead, so every key here is optional. */
export interface NodeMetaWire {
  goal?: string
  task?: string
  context?: string[]
  constraints?: string[]
  wait_on?: string | null
  hands_to?: FunctionName[]
  stats?: FnStatsWire
  run_id?: string
}

/** GraphNodeOut — models.py:137. */
export interface GraphNodeWire {
  id: string
  kind: 'root' | 'department' | 'division' | 'function' | 'step'
  label: string
  status: NodeState
  detail?: string
  chat_session_id?: string | null
  dept_id?: string | null
  task_id?: string | null
  fn?: FunctionName | null
  meta?: NodeMetaWire
}

/** AtomOut — models.py:657. `body` is a free JsonObject, read defensively. */
export interface AtomWire {
  id: string
  schema?: string
  node_id: string
  task_id?: string | null
  state: AtomDisplay
  goal: string
  attempt: number
  ts_open: string
  ts_closed?: string | null
  body?: Record<string, unknown>
  usage?: UsageTotalsWire
}

/** ChatSessionOut — models.py:205 (only the keys the drawer reads). */
export interface ChatSessionWire {
  id: string
  node_id: string
  kind: 'org' | 'department' | 'division' | 'function' | 'step' | 'legacy'
  title: string
  writable: boolean
  status: 'active' | 'archived'
  last_message_id?: number
  note?: string
}

/** TaskOut — models.py:600 (the keys the drawer reads). */
export interface TaskWire {
  id: string
  dept_name?: string
  title: string
  status: string
  outcome?: string
  usage?: UsageTotalsWire
}

/** NodeDetail — models.py:731 (the answer of GET /api/graph/nodes/{id}). */
export interface NodeDetailWire {
  node: GraphNodeWire
  session?: ChatSessionWire | null
  atoms?: AtomWire[]
  usage_total?: UsageTotalsWire
  task?: TaskWire | null
  archived_chats?: ChatSessionWire[]
}

/** ChatMessageOut — models.py:495 (the keys the drawer renders). */
export interface ChatMessageWire {
  id: number
  session_id: string
  role: 'user' | 'agent' | 'system'
  who: string
  kind: 'text' | 'question' | 'card' | 'note' | 'error'
  text: string
  state?: 'ok' | 'pending' | 'error'
  at: string
}

/** MessagePage — chat.py:32. */
export interface MessagePageWire {
  messages: ChatMessageWire[]
  next_after: number
}

/** ChatPost — models.py:565 (the write; only `text` is sent from the drawer). */
export interface ChatPostBody {
  text: string
}

// ---- the view (what NodeDrawer renders) ----------------------------------------------------------

export type StatusTone = 'done' | 'working' | 'building' | 'waiting' | 'passed' | 'neutral' | 'blue' | 'amber'

export interface AtomView {
  id: string
  shortId: string
  state: AtomDisplay
  stateWord: string
  tone: StatusTone
  goal: string
  attempt: number
  constraints: string[]
  context: string[]
  reason: string
  usage: string
  /** What the atom PRODUCED, in plain words (D157: `produced` of a function turn, `output` of a builder). */
  made: string[]
  /** The module that did the work: "code, no AI call", "Claude (sonnet)", "a Sutra skill", … */
  module: string
}

export interface NodeView {
  id: string
  kind: GraphNodeWire['kind']
  kindWord: string
  label: string
  title: string
  isFunction: boolean
  fn: FunctionName | null
  status: NodeState
  statusWord: string
  tone: StatusTone
  detail: string
  /** The node's active chat session, bound to the Chat tab. */
  sessionId: string | null
  /** Whether the composer may post (the backend refuses function/step chats). */
  writable: boolean
  chatTitle: string
  goal: string
  task: string
  context: string[]
  constraints: string[]
  handsTo: string[]
  waitOn: string | null
  usage: string
  stats: string
  atoms: AtomView[]
  atomsTotal: number
  liveTask: { title: string; status: string; outcome: string } | null
  archivedChats: number
  /** The team this node belongs to (its own id for a team), for the team panel + go-to-tab links. */
  deptId: string | null
  /** A function node's Go-to-tab link: which tab of the team page holds its work. */
  goTab: { tab: string; label: string } | null
}

export interface MessageView {
  id: string
  role: 'user' | 'agent' | 'system'
  who: string
  kind: ChatMessageWire['kind']
  text: string
  at: string
  errored: boolean
}

// ---- words (ported from fnode_view.js) -----------------------------------------------------------

const FUNCTION_NAMES: Record<FunctionName, string> = {
  identity: 'Identity',
  adaptation: 'Adaptation',
  priority: 'Priority',
  coordination: 'Coordination',
  audit: 'Audit',
}
const PERSONA: Record<FunctionName, string> = {
  identity: 'Client Lead',
  adaptation: 'Strategist',
  priority: 'Prioritiser',
  coordination: 'Scheduler',
  audit: 'Quality Reviewer',
}
const KIND_WORDS: Record<GraphNodeWire['kind'], string> = {
  root: 'root',
  department: 'team',
  division: 'division',
  function: 'function',
  step: 'step',
}
const STATE_WORDS: Record<NodeState, string> = {
  idle: 'idle',
  running: 'running now',
  waiting: 'waiting',
  waiting_on_you: 'waiting on you',
  fault: 'blocked',
  filed: 'filed',
  done_unchecked: 'done · checks did not pass',
  left_open: 'left open',
  not_made: 'not made',
}
const STATE_TONE: Record<NodeState, StatusTone> = {
  idle: 'neutral',
  running: 'working',
  waiting: 'waiting',
  waiting_on_you: 'waiting',
  fault: 'amber',
  filed: 'done',
  done_unchecked: 'amber',
  left_open: 'amber',
  not_made: 'neutral',
}
const ATOM_STATE_WORDS: Record<AtomDisplay, string> = {
  open: 'OPEN',
  closed: 'CLOSED',
  verify_failed: 'VERIFY FAILED',
  refused: 'REFUSED',
  abandoned: 'ABANDONED',
}
const ATOM_TONE: Record<AtomDisplay, StatusTone> = {
  open: 'working',
  closed: 'done',
  verify_failed: 'amber',
  refused: 'neutral',
  abandoned: 'neutral',
}

/** FN_TAB (fnode_view.js): the team-page tab that holds each function's work. */
const FN_TAB: Record<FunctionName, string> = {
  identity: 'charter',
  adaptation: 'workflows',
  priority: 'conflicts',
  coordination: 'timeline',
  audit: 'audit',
}

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clean = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(clean).filter(Boolean) : [])
const group = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const unit = (n: number, one: string, many: string): string => `${group(n)} ${n === 1 ? one : many}`

function money(usd: number): string {
  if (usd === 0) return '$0.00'
  return usd < 0.01 ? 'under $0.01' : `$${usd.toFixed(2)}`
}

function secondsText(s: number): string {
  const secs = isFiniteNum(s) && s > 0 ? s : 0
  return `${secs < 10 ? String(Math.round(secs * 10) / 10) : group(secs)} s`
}

/** "12 calls · $0.42 · 7,000 in / 2,120 out tokens"; a missing part is left out. */
export function usageText(usage: UsageTotalsWire | null | undefined): string {
  const u = usage ?? {}
  const parts: string[] = []
  if (isFiniteNum(u.calls) && u.calls >= 0) parts.push(unit(Math.floor(u.calls), 'call', 'calls'))
  if (isFiniteNum(u.usd) && u.usd >= 0) parts.push(money(u.usd))
  const ti = u.tokens_in
  const to = u.tokens_out
  if (isFiniteNum(ti) && isFiniteNum(to)) parts.push(`${group(ti)} in / ${group(to)} out tokens`)
  else if (isFiniteNum(ti)) parts.push(`${group(ti)} tokens in`)
  else if (isFiniteNum(to)) parts.push(`${group(to)} tokens out`)
  return parts.join(' · ')
}

/** "12 calls, 41 s, 1 atom open, 5 closed" (+ ", 1 failed" when one failed). */
export function statsText(stats: FnStatsWire | null | undefined): string {
  const s = stats ?? {}
  const num = (v: unknown): number => (isFiniteNum(v) && v >= 0 ? Math.floor(v) : 0)
  const parts = [
    unit(num(s.calls), 'call', 'calls'),
    secondsText(isFiniteNum(s.seconds) ? s.seconds : 0),
    `${unit(num(s.atoms_open), 'atom', 'atoms')} open`,
    `${num(s.atoms_closed)} closed`,
  ]
  if (num(s.atoms_failed) > 0) parts.push(`${num(s.atoms_failed)} failed`)
  return parts.join(', ')
}

function whoWord(waitOn: string): string {
  const w = clean(waitOn)
  if (w === 'you') return 'you'
  if (w in PERSONA) return PERSONA[w as FunctionName]
  if (/^W-\d+$/.test(w)) return `${w} Builder`
  return w || 'someone'
}

function statusWord(state: NodeState, isFunction: boolean, waitOn: string | null): string {
  if (isFunction && (state === 'waiting' || state === 'waiting_on_you') && waitOn) {
    return `waiting on ${whoWord(waitOn)}`
  }
  return STATE_WORDS[state] ?? 'idle'
}

function functionKey(node: GraphNodeWire): FunctionName | null {
  if (node.fn && node.fn in PERSONA) return node.fn
  const tail = node.id.slice(node.id.lastIndexOf('.') + 1)
  if (tail in PERSONA) return tail as FunctionName
  const label = clean(node.label).toLowerCase()
  if (label in PERSONA) return label as FunctionName
  return null
}

// ---- mappers (pure) ------------------------------------------------------------------------------

/** A model named in `usage` / `body.model`: "Claude (sonnet)", provider told from the family. */
function modelLabel(model: unknown, provider: unknown): string {
  const m = clean(model)
  const p = clean(provider)
  if (p !== '') return p.charAt(0).toUpperCase() + p.slice(1) + (m ? ` (${m})` : '')
  if (m === '') return ''
  if (/^(claude|sonnet|opus|haiku)/i.test(m)) return `Claude (${m})`
  if (/^(gpt|o\d|codex)/i.test(m)) return `Codex (${m})`
  return m
}
function modelsOf(usage: UsageTotalsWire | undefined, body: Record<string, unknown>): string[] {
  const u = (usage ?? {}) as Record<string, unknown>
  const named = (Array.isArray(u.models) ? (u.models as unknown[]) : [])
    .map((m) => (m && typeof m === 'object' ? modelLabel((m as Record<string, unknown>).model, (m as Record<string, unknown>).provider) : modelLabel(m, '')))
    .filter(Boolean)
  if (named.length === 0 && clean(u.model) !== '') named.push(modelLabel(u.model, u.provider))
  if (named.length === 0 && clean(body.model) !== '') named.push(modelLabel(body.model, ''))
  return named
}
/** What an atom produced (D157): the plain-words name of each `produced` / `output` item. */
function madeOf(list: unknown): string[] {
  return (Array.isArray(list) ? list : [])
    .map((o) => {
      if (typeof o === 'string') return clean(o)
      if (o && typeof o === 'object') {
        const r = o as Record<string, unknown>
        const name = clean(r.name)
        const tail = [clean(r.form), clean(r.ref)].filter(Boolean).join(', ')
        return name ? (tail ? `${name} (${tail})` : name) : ''
      }
      return ''
    })
    .filter(Boolean)
}
/** The module that did the atom's work, in plain words (ports fnode_view.howText). */
function moduleOf(body: Record<string, unknown>, usage: UsageTotalsWire | undefined, schema: string): string {
  const builder = schema === 'atom/1'
  const work = (body.work && typeof body.work === 'object' ? body.work : {}) as Record<string, unknown>
  const how = (body.how && typeof body.how === 'object' ? body.how : {}) as Record<string, unknown>
  const kind = builder ? (clean(how.kind).toLowerCase() === 'code' ? 'bash' : 'llm') : clean(work.dispatch_kind)
  if (kind === 'bash') return 'code, no AI call'
  if (kind === 'manual') return 'you'
  if (kind === 'skill') return 'a Sutra skill'
  const models = modelsOf(usage, body)
  if (models.length > 0) return models.join(', ')
  const agent = clean(builder ? how.agent : work.agent)
  if (builder) return 'AI builds it' + (agent ? `: ${agent}` : '')
  return 'an AI model'
}

export function mapAtom(raw: AtomWire): AtomView {
  const body = (raw.body ?? {}) as Record<string, unknown>
  const id = clean(raw.id)
  const state = (clean(raw.state) || 'open') as AtomDisplay
  const known = state in ATOM_STATE_WORDS
  const refusal = body.refusal && typeof body.refusal === 'object' ? (body.refusal as Record<string, unknown>) : null
  const reason = state === 'refused' ? clean(refusal?.message) : clean(body.reason)
  const schema = clean(raw.schema)
  const builder = schema === 'atom/1'
  return {
    id,
    shortId: id.slice(id.lastIndexOf(':') + 1) || id,
    state,
    stateWord: known ? ATOM_STATE_WORDS[state] : (clean(state).replace(/_/g, ' ').toUpperCase() || 'UNKNOWN'),
    tone: known ? ATOM_TONE[state] : 'neutral',
    goal: clean(raw.goal),
    attempt: isFiniteNum(raw.attempt) && raw.attempt >= 0 ? Math.floor(raw.attempt) : 0,
    constraints: strings((body.constraints as unknown[] | undefined)?.map((c) => (typeof c === 'string' ? c : clean((c as Record<string, unknown>)?.text)))),
    context: strings(body.context),
    reason,
    usage: usageText(raw.usage),
    // a refused atom never ran, so it produced nothing
    made: state === 'refused' ? [] : madeOf(builder ? body.output : body.produced),
    module: moduleOf(body, raw.usage, schema),
  }
}

/** Open atoms first, then the newest by ts_open (stable where they tie). */
function orderAtoms(atoms: AtomWire[]): AtomWire[] {
  return atoms
    .map((a, i) => [a, i] as const)
    .sort((x, y) => {
      const rank = (a: AtomWire): number => (clean(a.state) === 'open' ? 0 : 1)
      const r = rank(x[0]) - rank(y[0])
      if (r !== 0) return r
      const ox = clean(x[0].ts_open)
      const oy = clean(y[0].ts_open)
      if (oy > ox) return 1
      if (oy < ox) return -1
      return x[1] - y[1]
    })
    .map((pair) => pair[0])
}

/** Read one NodeDetail into the view the drawer draws. Invents nothing: an absent
 *  field becomes an empty string / list, never a sample. */
export function mapNode(detail: NodeDetailWire): NodeView {
  const node = detail.node
  const meta = node.meta ?? {}
  const isFunction = node.kind === 'function'
  const fn = isFunction ? functionKey(node) : null
  const waitOn = clean(meta.wait_on) || null
  const session = detail.session ?? null
  const atoms = orderAtoms((detail.atoms ?? []).filter((a) => a && typeof a === 'object')).map(mapAtom)
  const statsTotal = isFiniteNum(meta.stats?.atoms_total) ? Number(meta.stats?.atoms_total) : 0
  const live = detail.task ?? null
  const persona = fn ? `${FUNCTION_NAMES[fn]} · ${PERSONA[fn]}` : ''
  return {
    id: clean(node.id),
    kind: node.kind,
    kindWord: KIND_WORDS[node.kind] ?? 'node',
    label: clean(node.label),
    title: persona || clean(node.label) || clean(node.id) || 'Node',
    isFunction,
    fn,
    status: node.status,
    statusWord: statusWord(node.status, isFunction, waitOn),
    tone: STATE_TONE[node.status] ?? 'neutral',
    detail: clean(node.detail),
    sessionId: session ? clean(session.id) : clean(node.chat_session_id) || null,
    writable: session ? session.writable === true : false,
    chatTitle: session ? clean(session.title) : '',
    goal: clean(meta.goal),
    task: clean(meta.task),
    context: strings(meta.context),
    constraints: strings(meta.constraints),
    handsTo: (Array.isArray(meta.hands_to) ? meta.hands_to : [])
      .filter((f): f is FunctionName => typeof f === 'string' && f in FUNCTION_NAMES)
      .map((f) => `${FUNCTION_NAMES[f]} · ${PERSONA[f]}`),
    waitOn,
    usage: usageText(detail.usage_total),
    stats: isFunction ? statsText(meta.stats) : '',
    atoms,
    atomsTotal: Math.max(statsTotal, atoms.length),
    liveTask: live ? { title: clean(live.title), status: clean(live.status), outcome: clean(live.outcome) } : null,
    archivedChats: Array.isArray(detail.archived_chats) ? detail.archived_chats.length : 0,
    deptId: node.kind === 'department' ? clean(node.id) || null : clean(node.dept_id) || null,
    goTab: isFunction && fn ? { tab: FN_TAB[fn], label: `Go to the ${FUNCTION_NAMES[fn]} tab` } : null,
  }
}

export function mapMessages(page: MessagePageWire | null | undefined): MessageView[] {
  const list = page && Array.isArray(page.messages) ? page.messages : []
  return list.map((m) => ({
    id: String(m.id),
    role: m.role,
    who: clean(m.who),
    kind: m.kind,
    text: typeof m.text === 'string' ? m.text : '',
    at: clean(m.at),
    errored: m.kind === 'error' || m.state === 'error',
  }))
}

// ---- fetch / write -------------------------------------------------------------------------------

/** GET /api/graph/nodes/{node_id}. An id the server could never answer is a local 404
 *  (never sent), mirroring the recipes client. */
export async function fetchNode(nodeId: string): Promise<NodeView> {
  if (!ID_PATTERN.test(nodeId)) throw new ApiError(404, `GET /api/graph/nodes/${nodeId} -> 404`, 'not_found')
  const raw = await api.get<NodeDetailWire>(`/api/graph/nodes/${nodeId}`)
  return mapNode(raw)
}

/** GET /api/chats/{sid}/messages[?after=] — oldest first. */
export async function fetchMessages(sid: string, after = 0): Promise<{ messages: MessageView[]; nextAfter: number }> {
  if (!ID_PATTERN.test(sid)) throw new ApiError(404, `GET /api/chats/${sid}/messages -> 404`, 'not_found')
  const qs = after > 0 ? `?after=${after}` : ''
  const page = await api.get<MessagePageWire>(`/api/chats/${sid}/messages${qs}`)
  return { messages: mapMessages(page), nextAfter: isFiniteNum(page?.next_after) ? page.next_after : after }
}

/** POST /api/chats/{sid}/messages — WIRED for the composer; this workstream never calls
 *  it against a live server (it spends model quota, RULE 7). Tests stub fetch. */
export async function postMessage(sid: string, text: string): Promise<unknown> {
  const body: ChatPostBody = { text }
  return api.post(`/api/chats/${sid}/messages`, body)
}

// ---- the dev / test mock (returned synchronously by the hook when !LIVE) --------------------------
// Never used in the served app (LIVE true): there the drawer reads the real endpoint.

/** A realistic NodeDetail for vite dev / tests, shaped exactly like the wire. */
export function mockNode(nodeId: string): NodeDetailWire {
  const id = ID_PATTERN.test(nodeId) ? nodeId : 'web.identity'
  const sid = 'cs_0123456789ab'
  return {
    node: {
      id,
      kind: 'function',
      label: 'Identity',
      status: 'running',
      detail: 'Reading the brief and the client’s goals.',
      chat_session_id: sid,
      dept_id: 'web',
      task_id: 'tsk_0123456789ab',
      fn: 'identity',
      meta: {
        goal: 'Hold the client’s intent and keep every decision true to it.',
        task: 'J2.a sets the charter from the brief',
        context: ['charter', 'chat', 'lessons'],
        constraints: ['Never widen the scope without the client', 'Never ship past the agreed budget'],
        wait_on: null,
        hands_to: ['adaptation', 'priority', 'coordination', 'audit'],
        stats: { calls: 12, seconds: 41, tokens_in: 7000, tokens_out: 2120, atoms_open: 1, atoms_closed: 5, atoms_failed: 1, atoms_total: 7 },
      },
    },
    session: { id: sid, node_id: id, kind: 'function', title: 'Identity', writable: false, status: 'active', last_message_id: 2 },
    atoms: [
      {
        id: 'r1:W-1.a1',
        schema: 'work-atom/0.3',
        node_id: id,
        task_id: 'tsk_0123456789ab',
        state: 'open',
        goal: 'Write the charter from the brief',
        attempt: 1,
        ts_open: '2026-12-03T09:00:00Z',
        ts_closed: null,
        body: {
          constraints: ['Stay within the brief'],
          context: ['the brief'],
          produced: [{ name: 'A one-line charter', form: 'note' }],
          model: 'sonnet',
        },
        usage: { calls: 3, usd: 0.12, tokens_in: 2000, tokens_out: 640 },
      },
      {
        id: 'r1:W-0.a1',
        schema: 'work-atom/0.3',
        node_id: id,
        state: 'closed',
        goal: 'Read the brief and the saved lessons',
        attempt: 1,
        ts_open: '2026-12-03T08:40:00Z',
        ts_closed: '2026-12-03T08:52:00Z',
        body: {},
        usage: { calls: 2, usd: 0.05, tokens_in: 1200, tokens_out: 300 },
      },
    ],
    usage_total: { calls: 12, usd: 0.42, tokens_in: 7000, tokens_out: 2120 },
    task: { id: 'tsk_0123456789ab', dept_name: 'Web', title: 'Build the landing page', status: 'running', outcome: '', usage: {} },
    archived_chats: [],
  }
}

export function mockMessages(): MessagePageWire {
  return {
    messages: [
      { id: 1, session_id: 'cs_0123456789ab', role: 'user', who: 'You', kind: 'text', text: 'What is the single most important goal here?', state: 'ok', at: '2026-12-03T08:41:00Z' },
      { id: 2, session_id: 'cs_0123456789ab', role: 'agent', who: 'Identity', kind: 'text', text: 'A landing page that signs up the lead’s own waitlist — nothing wider than that.', state: 'ok', at: '2026-12-03T08:42:00Z' },
    ],
    next_after: 2,
  }
}
