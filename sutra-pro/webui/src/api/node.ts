/** The record of one agent of a team (screens/org/AgentRecord): the wire shapes, the mappers and the read.
 *
 *  Backend (reads need no token):
 *    GET  /api/graph/nodes/{node_id}      -> NodeDetail       (sutra_app/orchestrator/api/graph.py, get_node)
 *
 *  Nothing is invented: every field of the wire is a field of a real Pydantic model (sutra_app/orchestrator/models.py), and only
 *  those that the record shows are named. */
import { JOB } from '../lib/faces'
import { money, tokens } from '../lib/money'
import { api, ApiError, refusalText } from './client'

// Every id in a URL (design 6.1); graph.py and chat.py use the same pattern (ID_PATTERN).
const ID_PATTERN = /^[A-Za-z0-9_.:\-]{1,120}$/

// ---- the wire (sutra_app/orchestrator/models.py) -------------------------------------------------

/** NodeState — sutra_app/library/node.py. */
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

/** FunctionName — sutra_app/library/types.py. */
export type FunctionName = 'identity' | 'adaptation' | 'priority' | 'coordination' | 'audit'

export type AtomDisplay = 'open' | 'verify_failed' | 'closed' | 'refused' | 'abandoned'

/** UsageTotals. */
export interface UsageTotalsWire {
  calls?: number
  usd?: number | null
  tokens_in?: number | null
  tokens_out?: number | null
}

/** FnStats. */
export interface FnStatsWire {
  calls?: number
  seconds?: number
  atoms_open?: number
  atoms_closed?: number
  atoms_failed?: number
  atoms_total?: number
}

/** AtomOut. `body` is a free JsonObject, read defensively. */
export interface AtomWire {
  id: string
  schema?: string
  state: AtomDisplay
  goal: string
  attempt: number
  ts_open: string
  body?: Record<string, unknown>
  usage?: UsageTotalsWire
}

/** NodeDetail of one of the five: `node` is a GraphNodeOut, its `meta` a FnDetailMeta. */
export interface NodeDetailWire {
  node: {
    status: NodeState
    detail?: string
    dept_id?: string | null
    meta?: {
      goal?: string
      context?: string[]
      constraints?: string[]
      wait_on?: string | null
      hands_to?: FunctionName[]
      stats?: FnStatsWire
    }
  }
  atoms?: AtomWire[]
  usage_total?: UsageTotalsWire
  task?: { title: string; status: string } | null
}

// ---- the view (what AgentRecord shows) -----------------------------------------------------------

export interface AtomView {
  id: string
  state: AtomDisplay
  stateWord: string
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
  status: NodeState
  statusWord: string
  detail: string
  goal: string
  context: string[]
  constraints: string[]
  handsTo: string[]
  usage: string
  stats: string
  atoms: AtomView[]
  atomsTotal: number
  liveTask: { title: string; status: string } | null
  /** The team it belongs to. */
  deptId: string | null
}

// ---- words ---------------------------------------------------------------------------------------

const STATE_WORDS: Record<NodeState, string> = {
  idle: 'not at work now',
  running: 'at work',
  waiting: 'waiting',
  waiting_on_you: 'waits for you',
  fault: 'did not finish',
  filed: 'done',
  done_unchecked: 'done, checks did not pass',
  left_open: 'done, with open items',
  not_made: 'not started',
}
const ATOM_STATE_WORDS: Record<AtomDisplay, string> = {
  open: 'at work on it',
  closed: 'done',
  verify_failed: 'check failed',
  refused: 'refused',
  abandoned: 'given up',
}

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const clean = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(clean).filter(Boolean) : [])
const group = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const unit = (n: number, one: string, many: string): string => `${group(n)} ${n === 1 ? one : many}`

function secondsText(s: number): string {
  const secs = isFiniteNum(s) && s > 0 ? s : 0
  return `${secs < 10 ? String(Math.round(secs * 10) / 10) : group(secs)} s`
}

/** "12 calls · $0.42 · 7k in / 2k out tokens"; a missing part is left out. */
export function usageText(usage: UsageTotalsWire | null | undefined): string {
  const u = usage ?? {}
  const parts: string[] = []
  if (isFiniteNum(u.calls) && u.calls >= 0) parts.push(unit(Math.floor(u.calls), 'call', 'calls'))
  if (isFiniteNum(u.usd) && u.usd >= 0) parts.push(money(u.usd))
  const ti = u.tokens_in
  const to = u.tokens_out
  if (isFiniteNum(ti) && isFiniteNum(to)) parts.push(`${tokens(ti)} in / ${tokens(to)} out tokens`)
  else if (isFiniteNum(ti)) parts.push(`${tokens(ti)} tokens in`)
  else if (isFiniteNum(to)) parts.push(`${tokens(to)} tokens out`)
  return parts.join(' · ')
}

/** "12 calls, 41 s, 1 atom open, 5 closed" (+ ", 1 failed" when one failed). */
export function statsText(stats: FnStatsWire | null | undefined): string {
  const s = stats ?? {}
  const num = (v: unknown): number => (isFiniteNum(v) && v >= 0 ? Math.floor(v) : 0)
  const parts = [
    unit(num(s.calls), 'call', 'calls'),
    secondsText(isFiniteNum(s.seconds) ? s.seconds : 0),
    `${num(s.atoms_open)} open`,
    `${num(s.atoms_closed)} done`,
  ]
  if (num(s.atoms_failed) > 0) parts.push(`${num(s.atoms_failed)} failed`)
  return parts.join(', ')
}

function whoWord(w: string): string {
  if (w === 'you') return 'you'
  if (w in JOB) return JOB[w as FunctionName]
  if (/^W-\d+$/.test(w)) return `the builder of ${w.replace('-', '')}`
  return w
}

function statusWord(state: NodeState, waitOn: string): string {
  if ((state === 'waiting' || state === 'waiting_on_you') && waitOn) return `waits for ${whoWord(waitOn)}`
  return STATE_WORDS[state] ?? STATE_WORDS.idle
}

/** A node the engine reports `running` whose team has nothing active (D611, D621; `quiet` is the team's verdict, `hooks/useTeamQuiet`) says what the graph says for it:
 *  waiting. Any other node, or no verdict, is returned as it is. Pure. */
export function quietNodeView(view: NodeView, quiet: Readonly<Record<string, number | null>>): NodeView {
  if (view.status !== 'running' || !view.deptId || typeof quiet[view.deptId] !== 'number') return view
  return { ...view, status: 'waiting', statusWord: STATE_WORDS.waiting }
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
/** The module that did the atom's work, in plain words. */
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
  const refusal = body.refusal && typeof body.refusal === 'object' ? (body.refusal as Record<string, unknown>) : null
  const reason = state === 'refused' ? clean(refusal?.message) : clean(body.reason)
  const schema = clean(raw.schema)
  const builder = schema === 'atom/1'
  return {
    id,
    state,
    stateWord: ATOM_STATE_WORDS[state] ?? state.replace(/_/g, ' '),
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

/** Read one NodeDetail into the view the record shows. Invents nothing: an absent
 *  field becomes an empty string / list, never a sample. */
export function mapNode(detail: NodeDetailWire): NodeView {
  const node = detail.node
  const meta = node.meta ?? {}
  const atoms = orderAtoms((detail.atoms ?? []).filter((a) => a && typeof a === 'object')).map(mapAtom)
  const statsTotal = isFiniteNum(meta.stats?.atoms_total) ? Number(meta.stats?.atoms_total) : 0
  const live = detail.task ?? null
  return {
    status: node.status,
    statusWord: statusWord(node.status, clean(meta.wait_on)),
    detail: clean(node.detail),
    goal: clean(meta.goal),
    context: strings(meta.context),
    constraints: strings(meta.constraints),
    handsTo: (Array.isArray(meta.hands_to) ? meta.hands_to : [])
      .filter((f): f is FunctionName => typeof f === 'string' && f in JOB)
      .map((f) => JOB[f]),
    usage: usageText(detail.usage_total),
    stats: statsText(meta.stats),
    atoms,
    atomsTotal: Math.max(statsTotal, atoms.length),
    liveTask: live ? { title: clean(live.title), status: clean(live.status) } : null,
    deptId: clean(node.dept_id) || null,
  }
}

// ---- the read ------------------------------------------------------------------------------------

/** GET /api/graph/nodes/{node_id}. An id the server could never answer is a local 404
 *  (never sent), mirroring the recipes client. */
export async function fetchNode(nodeId: string): Promise<NodeView> {
  if (!ID_PATTERN.test(nodeId)) throw new ApiError(404, refusalText(404), 'not_found')
  const raw = await api.get<NodeDetailWire>(`/api/graph/nodes/${nodeId}`)
  return mapNode(raw)
}
