/* The Map in the J2 look (D713): the run's map/1 (GET /api/map) read as Sutra's architecture, and the five layouts the Map draws it in.
 * Pure: no DOM, no Three.js. The scene (three/J2MapScene) paints what this returns; the tab (MapTab) keeps the state.
 *
 *   Tree   Charter on top, each team just above what it made, curved lines; the Management layer (You and the five functions) above it.
 *   Line   the run as one line: You, the Management layer, then Charter -> team -> artifact -> ...; "given to" arcs for reads further on.
 *   orbit  one thing as the sun with what touches it round it: a team (its artifact, its workflows, what it read), an artifact (its files,
 *          the workflows that made it, the teams and functions that touch it) or a workflow (what it read, what read it, its team, its artifact).
 *
 * Every node and line comes from a record of the run: a line the run did not record is never drawn (which workflow wrote which file is
 * not recorded, so no line says so). Colour means status only. */
import type { MapEdge, MapNode, MapWorkflow, RunMap } from '../../../api/runMap'

/* ---------------------------------------------------------------- words ---------------------------------------------------------------- */

export const FN_ORDER = ['identity', 'adaptation', 'priority', 'coordination', 'audit'] as const
export type FnKey = (typeof FN_ORDER)[number]
/** The five functions, each shown by its function's name. */
export const FN: Record<FnKey, { name: string; fn: string; does: string }> = {
  identity: {
    name: 'Identity',
    fn: 'Identity',
    does: 'Talks to you, writes down what you want and keeps the team on track',
  },
  adaptation: {
    name: 'Adaptation',
    fn: 'Adaptation',
    does: 'Plans the work: splits your request into workflows',
  },
  priority: {
    name: 'Priority',
    fn: 'Priority',
    does: 'Picks what comes first and keeps the budget',
  },
  coordination: {
    name: 'Coordination',
    fn: 'Coordination',
    does: 'Hands out the work in order',
  },
  audit: {
    name: 'Audit',
    fn: 'Audit',
    does: 'Checks every part, and the whole, against your list',
  },
}
export const WORDS: Record<string, string> = {
  filed: 'filed and checked',
  done: 'done',
  done_unchecked: 'done · checks did not pass',
  running: 'running now',
  left_open: 'left open',
  waiting: 'waiting',
  waiting_on_you: 'waiting on you',
  fault: 'fault',
  not_made: 'not made',
  registered: 'planned, not started',
  idle: '',
  failed: 'failed',
}
export const SHORT: Record<string, string> = {
  filed: 'filed',
  done: 'done',
  done_unchecked: 'checks did not pass',
  running: 'running',
  left_open: 'left open',
  waiting: 'waiting',
  waiting_on_you: 'waiting on you',
  fault: 'fault',
  not_made: 'not made',
  registered: 'not started',
  idle: '',
  failed: 'failed',
}
export type Tone = 'ok' | 'warn' | 'bad' | 'idle'
const TONES: Record<string, Tone> = {
  filed: 'ok',
  done: 'ok',
  done_unchecked: 'warn',
  left_open: 'warn',
  waiting: 'warn',
  waiting_on_you: 'warn',
  fault: 'bad',
  failed: 'bad',
  running: 'ok',
}
export const tone = (s: string): Tone => TONES[s] ?? 'idle'
export const words = (s: string): string => WORDS[s] ?? s

/** A team shown under another name on the Map: the team the engine calls "Web Developer" is "Workflows". */
const TEAM_NAME: Record<string, string> = { 'Web Developer': 'Workflows' }
export function teamName(persona: string): string {
  const p = persona.trim()
  return TEAM_NAME[p] ?? (p || 'Team')
}

/* --------------------------------------------------------------- helpers --------------------------------------------------------------- */

const uniq = <T>(a: T[]): T[] => [...new Set(a)]
export const readable = (n: string): string => {
  const t = /\s/.test(n) ? n : String(n).replace(/[-_]+/g, ' ').trim()
  return t ? t[0].toUpperCase() + t.slice(1) : n
}
export const wnum = (id: string): number => Number((String(id).match(/\d+/) ?? ['0'])[0])
/** A function's message for you to read: no @handles, "you" for the Requester. */
export const plain = (t: string): string =>
  String(t || '')
    .replace(/(?<![\w.])@[\w-]+[,:]?\s*/g, '')
    .replace(/\bthe Requester\b/gi, 'you')
    .replace(/\bRequester\b/g, 'you')
    .replace(/\s{2,}/g, ' ')
    .trim()
export const clip = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n - 1)}…` : t)
export const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`
const r1 = (v: number): number => Math.round(v * 10) / 10

/* ---------------------------------------------------------------- model ---------------------------------------------------------------- */

/** One node of the run, its repeats folded (map/1 repeats an artifact once per file): `files` holds every file once (`\` and `/` are one). */
export interface MNode extends MapNode {
  files: string[]
}
export interface MWorkflow extends MapWorkflow {
  label: string
  readBy: string[]
  team: string
  /** The status the Map shows (map-schema.md, Statuses): done with its atom still open or failing verify is "done · checks did not pass";
   *  every atom abandoned is "not made". */
  shown: string
}

export interface Model {
  map: RunMap
  by: Record<string, MNode>
  order: string[]
  wf: Record<string, MWorkflow>
  /** The lattice: recorded step and handoff lines between artifacts and teams. */
  L: MapEdge[]
  teams: string[]
  made: Record<string, string>
  madeBy: Record<string, string>
  fns: MNode[]
  person: MNode | undefined
  /** Messages between you and the functions. */
  talks: MapEdge[]
  /** A function working on an artifact (wrote the charter, audits). */
  acts: MapEdge[]
  unplaced: string[]
}

export const shownStatus = (w: Pick<MapWorkflow, 'status' | 'atoms'>): string =>
  w.status === 'done' && (w.atoms === 'open' || w.atoms === 'verify_failed') ? 'done_unchecked' : w.atoms === 'abandoned' ? 'not_made' : w.status

export function buildModel(map: RunMap): Model {
  const by: Record<string, MNode> = {}
  const order: string[] = []
  for (const n of map.nodes) {
    if (!n.id) continue
    const file = n.file.replace(/\\/g, '/')
    const had = by[n.id]
    if (!had) {
      by[n.id] = {
        ...n,
        files: file && n.kind === 'work' && n.id !== 'work:charter' ? [file] : [],
      }
      order.push(n.id)
    } else {
      if (file && n.kind === 'work' && n.id !== 'work:charter' && !had.files.includes(file)) had.files.push(file)
      if (n.version !== null) had.version = Math.max(had.version ?? 0, n.version)
    }
  }
  const seen = new Set<string>()
  const edges = map.edges.filter((e) => {
    const k = `${e.kind}|${e.from}|${e.to}|${e.label}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const wf: Record<string, MWorkflow> = {}
  for (const w of map.workflows)
    wf[w.id] = {
      ...w,
      label: readable(w.name),
      readBy: [],
      team: '',
      shown: shownStatus(w),
    }
  for (const w of map.workflows) for (const r of uniq(w.reads)) if (wf[r] && !wf[r].readBy.includes(w.id)) wf[r].readBy.push(w.id)
  const isLat = (id: string): boolean => by[id] !== undefined && (by[id].kind === 'work' || by[id].kind === 'engine')
  const L = edges.filter((e) => (e.kind === 'step' || e.kind === 'handoff') && isLat(e.from) && isLat(e.to))
  const teams = order.filter((id) => by[id].kind === 'engine')
  const made: Record<string, string> = {}
  const madeBy: Record<string, string> = {}
  for (const e of L) {
    if (e.kind === 'step' && by[e.from].kind === 'engine' && by[e.to].kind === 'work') {
      made[e.from] = e.to
      madeBy[e.to] = e.from
    }
  }
  for (const t of teams) for (const w of by[t].workflows) if (wf[w] && !wf[w].team) wf[w].team = t
  const fns = FN_ORDER.map((k) => by[`fn:${k}`]).filter((n): n is MNode => n !== undefined)
  const sp = edges.filter((e) => e.kind === 'speaks_to' && by[e.from] !== undefined && by[e.to] !== undefined)
  const talks = sp.filter((e) => by[e.from].kind !== 'work' && by[e.to].kind !== 'work')
  const acts = sp.filter((e) => by[e.to].kind === 'work')
  const unplaced = Object.values(wf)
    .filter((w) => !w.box)
    .map((w) => w.id)
  return {
    map,
    by,
    order,
    wf,
    L,
    teams,
    made,
    madeBy,
    fns,
    person: by['person:requester'],
    talks,
    acts,
    unplaced,
  }
}

/** Checks passed and run by an artifact's workflows. */
export function checksOf(M: Model, id: string): { passed: number; run: number } {
  return (M.by[id]?.workflows ?? []).reduce(
    (s, w) =>
      M.wf[w]
        ? {
            passed: s.passed + M.wf[w].checks.passed,
            run: s.run + M.wf[w].checks.run,
          }
        : s,
    { passed: 0, run: 0 },
  )
}

/** What a node is called in a sentence: You, a function's name, a team's name, an artifact's label. */
export function nameOf(M: Model, id: string): string {
  if (id === 'person:requester') return 'You'
  if (id.startsWith('fn:')) return FN[id.slice(3) as FnKey]?.name ?? id
  const n = M.by[id]
  if (!n) return id
  return n.kind === 'engine' ? teamName(n.persona) : n.label
}

/* --------------------------------------------------------------- scenes ---------------------------------------------------------------- */

export interface Pt {
  x: number
  y: number
}
/** A line's shape: straight (2 points), quadratic (3) or cubic (4). */
export interface Path {
  kind: 'L' | 'Q' | 'C'
  p: Pt[]
}
export type NodeT = 'charter' | 'team' | 'artifact' | 'fn' | 'you' | 'sun' | 'wf' | 'file' | 'input'
export type Side = 'top' | 'bottom' | 'left' | 'right'

export interface SNode {
  /** The key a node keeps between layouts (so it glides from where it was). */
  k: string
  id: string
  t: NodeT
  x: number
  y: number
  r: number
  status: string
  label: string
  sub: string
  at?: Side
  /** Line view: every label under its node. */
  under?: boolean
  dim?: boolean
  /** The focused team: drawn as a pill. */
  pill?: { label: string; sub: string }
  /** team: its workflow count (one dot each, up to nine). */
  nw?: number
  /** function: which one. */
  fn?: FnKey
}
export type EdgeClass = 'step' | 'handoff' | 'talk' | 'acts' | 'given' | 'makes' | 'reads' | 'spoke' | 'part'
export interface SEdge {
  k: string
  from: string
  to: string
  path: Path
  cls: EdgeClass
  /** faint, whisper (drawn very light), hidden (shown only while a node at its end is lit). */
  weight?: 'faint' | 'whisper' | 'hidden'
  label: string
  source: string
  showLabel?: boolean
}
export interface Band {
  y: number
  label: string
  w: number
}
export interface Scene {
  kind: 'tree' | 'line' | 'solar'
  nodes: SNode[]
  edges: SEdge[]
  bands: Band[]
  rings: number[]
  at: Record<string, SNode>
  hint: string
  where: string
}

export type Solar = { kind: 'team' | 'art' | 'wf'; id: string }
export interface SceneState {
  view: 'tree' | 'line'
  focus: string
  solar: Solar | null
  mgmt: boolean
  chords: boolean
}

const GAP = 210
const ROW = 128

function lattice(M: Model): {
  rank: Record<string, number>
  rows: string[][]
  pos: Record<string, number>
} {
  const ids = M.order.filter((id) => M.by[id].kind === 'work' || M.by[id].kind === 'engine')
  const rank: Record<string, number> = {}
  for (const id of ids) rank[id] = 0
  for (let i = 0; i < ids.length + 2; i++) for (const e of M.L) if (rank[e.to] < rank[e.from] + 1 && rank[e.from] < 60) rank[e.to] = rank[e.from] + 1
  const rows: string[][] = []
  for (const id of ids) (rows[rank[id]] = rows[rank[id]] ?? []).push(id)
  const pos: Record<string, number> = {}
  rows.forEach((row) => row?.forEach((id, i) => (pos[id] = i - (row.length - 1) / 2)))
  const nb = (id: string, up: boolean): string[] => M.L.filter((e) => (up ? e.to === id : e.from === id)).map((e) => (up ? e.from : e.to))
  for (let s = 0; s < 8; s++) {
    const down = s % 2 === 0
    const seq = down ? rows.map((_, i) => i) : rows.map((_, i) => rows.length - 1 - i)
    for (const r of seq) {
      const row = rows[r]
      if (!row) continue
      const bc = (id: string): number => {
        const ns = nb(id, down).filter((x) => pos[x] !== undefined)
        return ns.length ? ns.reduce((a, x) => a + pos[x], 0) / ns.length : pos[id]
      }
      row.sort((a, b) => bc(a) - bc(b) || ids.indexOf(a) - ids.indexOf(b))
      row.forEach((id, i) => (pos[id] = i - (row.length - 1) / 2))
    }
  }
  return { rank, rows, pos }
}

const treeR = (n: number): number => r1(9 + 2.6 * Math.sqrt(n || 1))

function workNode(M: Model, id: string, x: number, y: number): SNode {
  const n = M.by[id]
  if (id === 'work:charter')
    return {
      k: id,
      id,
      t: 'charter',
      x,
      y,
      r: 13,
      status: n.status,
      label: 'Charter',
      sub: 'the plan every workflow reads',
    }
  if (n.kind === 'engine') {
    const nw = n.workflows.length
    return {
      k: id,
      id,
      t: 'team',
      x,
      y,
      r: treeR(nw),
      nw,
      status: n.status,
      label: teamName(n.persona),
      sub: plural(nw, 'workflow'),
    }
  }
  const c = checksOf(M, id)
  const parts = [n.version ? `v${n.version}` : '', c.run ? `${c.passed}/${c.run} checks` : '', SHORT[n.status] ?? ''].filter(Boolean)
  return {
    k: id,
    id,
    t: 'artifact',
    x,
    y,
    r: 11,
    status: n.status,
    label: n.label,
    sub: (n.tag && n.tag !== n.label ? `${n.tag} · ` : '') + (parts.join(' · ') || 'version not recorded'),
  }
}
function fnNode(n: MNode, x: number, y: number): SNode {
  const k = n.id.slice(3) as FnKey
  const F = FN[k]
  return {
    k: n.id,
    id: n.id,
    t: 'fn',
    x,
    y,
    r: 13,
    status: n.status,
    fn: k,
    label: F.name,
    sub: n.calls ? plural(n.calls, 'call') : 'no calls recorded',
  }
}
function youNode(M: Model, x: number, y: number): SNode {
  const n = M.person as MNode
  const from = M.talks.find((e) => e.from === n.id)
  const to = M.talks.find((e) => e.to === n.id)
  return {
    k: n.id,
    id: n.id,
    t: 'you',
    x,
    y,
    r: 12,
    status: n.status,
    label: 'You',
    sub: `${from?.n ?? 0} from you · ${to?.n ?? 0} to you`,
  }
}

const L_ = (P: Pt, Q: Pt): Path => ({ kind: 'L', p: [P, Q] })
/** A smooth line from P to Q; bow pushes it sideways (a line that skips rows takes its own lane). */
function curve(P: Pt, Q: Pt, bow: number): Path {
  const dy = Q.y - P.y
  if (!bow)
    return {
      kind: 'C',
      p: [P, { x: P.x, y: P.y + dy * 0.5 }, { x: Q.x, y: Q.y - dy * 0.5 }, Q],
    }
  return {
    kind: 'C',
    p: [P, { x: P.x + bow, y: P.y + dy * 0.35 }, { x: Q.x + bow, y: Q.y - dy * 0.35 }, Q],
  }
}
function arc(P: Pt, Q: Pt, s: number): Path {
  const mx = (P.x + Q.x) / 2
  const my = (P.y + Q.y) / 2
  const dx = Q.x - P.x
  const dy = Q.y - P.y
  const c = Math.hypot(dx, dy) || 1
  return {
    kind: 'Q',
    p: [P, { x: mx - (dy / c) * s, y: my + (dx / c) * s }, Q],
  }
}
const tip = (n: SNode, up = false): Pt => ({
  x: n.x,
  y: n.y + (up ? -1 : 1) * ((n.t === 'artifact' ? n.r * 0.86 : n.r) + 2),
})
const edge = (from: string, to: string, path: Path, cls: EdgeClass, extra: Partial<SEdge> = {}): SEdge => ({
  k: `${from}>${to}>${cls}`,
  from,
  to,
  path,
  cls,
  label: '',
  source: '',
  ...extra,
})

function manageEdges(M: Model, at: Record<string, SNode>, edges: SEdge[]): void {
  for (const e of M.talks) {
    const P = at[e.from]
    const Q = at[e.to]
    if (!P || !Q) continue
    const back = M.talks.some((x) => x.from === e.to && x.to === e.from) && e.from > e.to
    const rest = e.from === 'person:requester' || e.to === 'person:requester'
    const dx = Q.x - P.x
    // every message arc bows above the row, never through the labels under it
    const bow = Math.min(130, 22 + Math.abs(dx) * 0.14) + (back ? 18 : 0)
    const path = P.y === Q.y ? arc(P, Q, dx > 0 ? -bow : bow) : arc(P, Q, back ? 14 : -14)
    edges.push(
      edge(e.from, e.to, path, 'talk', {
        weight: rest ? undefined : 'hidden',
        label: plural(e.n ?? 0, 'message'),
        source: e.source,
      }),
    )
  }
  for (const e of M.acts) {
    const P = at[e.from]
    const Q = at[e.to]
    if (!P || !Q) continue
    edges.push(edge(e.from, e.to, curve({ x: P.x, y: P.y + P.r + 2 }, tip(Q, true), 0), 'acts', { weight: 'hidden', label: actLabel(e), source: e.source }))
  }
}
/** What a function did to an artifact: "4 audits", "6 AI calls" (the counted labels carry their number), else the recorded words. */
export const actLabel = (e: MapEdge): string =>
  e.label === 'audits' ? plural(e.n ?? 0, 'audit') : e.label === 'calls' ? plural(e.n ?? 0, 'AI call') : e.label || 'works on'

function sceneTree(M: Model, st: SceneState): Scene {
  const { rank, rows, pos } = lattice(M)
  const nodes: SNode[] = []
  const edges: SEdge[] = []
  const bands: Band[] = []
  const at: Record<string, SNode> = {}
  const top = st.mgmt ? 250 : 0
  const width = Math.max(...rows.map((r) => (r ? r.length : 0)), 1) * GAP
  rows.forEach((row, ri) =>
    row?.forEach((id) => {
      const n = workNode(M, id, pos[id] * GAP, top + ri * ROW)
      nodes.push(n)
      at[id] = n
    }),
  )
  for (const e of M.L) {
    const P = at[e.from]
    const Q = at[e.to]
    if (!P || !Q) continue
    const skip = rank[e.to] - rank[e.from] > 1
    const side = Q.x === P.x ? (rank[e.from] % 2 ? 1 : -1) : Math.sign(Q.x - P.x)
    edges.push(
      edge(e.from, e.to, curve(tip(P), tip(Q, true), skip ? side * 70 : 0), e.kind === 'handoff' ? 'handoff' : 'step', { label: e.label, source: e.source }),
    )
  }
  if (st.mgmt) {
    const W = Math.max(width, 5 * 180)
    const xs = M.fns.map((_, i) => (i - (M.fns.length - 1) / 2) * (W / 5))
    M.fns.forEach((f, i) => {
      const n = fnNode(f, xs[i], 120)
      nodes.push(n)
      at[f.id] = n
    })
    if (M.person) {
      const a = at['fn:identity']
      const n = youNode(M, a ? a.x : 0, 20)
      nodes.push(n)
      at[n.id] = n
    }
    bands.push({ y: -20, label: 'YOU', w: W }, { y: 78, label: 'MANAGEMENT LAYER', w: W }, { y: top - 52, label: 'TEAMS AND ARTIFACTS', w: W })
    manageEdges(M, at, edges)
  }
  const sc: Scene = {
    kind: 'tree',
    nodes,
    edges,
    bands,
    rings: [],
    at,
    hint: '',
    where: '',
  }
  const f = st.focus && at[st.focus] ? at[st.focus] : null
  if (f) focusTree(M, sc, f)
  sc.hint = f
    ? `${f.label} focused: what it read above it, what it made below it, and the teams that read that. Click it again to open the team; Esc, Back or empty space returns.`
    : 'Hover a node to see what flows in and out. Click a team to focus it, an artifact to open its orbit. Drag to pan, scroll or pinch to zoom.'
  return sc
}

/** The focused team: what it read and who made that above; what it made and who read that below. Everything else fades, its lines go. */
function focusTree(M: Model, sc: Scene, n: SNode): void {
  const id = n.id
  const keep = new Set([id])
  for (const e of M.L.filter((x) => x.to === id)) {
    keep.add(e.from)
    for (const x of M.L.filter((y) => y.to === e.from)) keep.add(x.from)
  }
  for (const e of M.L.filter((x) => x.from === id)) {
    keep.add(e.to)
    for (const x of M.L.filter((y) => y.from === e.to)) keep.add(x.to)
  }
  for (const x of sc.nodes) if (!keep.has(x.id)) x.dim = true
  sc.edges = sc.edges.filter((e) => keep.has(e.from) && keep.has(e.to))
  const w = WORDS[M.by[id].status]
  n.pill = {
    label: n.label,
    sub: `${plural(n.nw ?? 0, 'workflow')}${w ? ` · ${w}` : ''}`,
  }
}

function sceneLine(M: Model): Scene {
  const { rows, pos } = lattice(M)
  const nodes: SNode[] = []
  const edges: SEdge[] = []
  const at: Record<string, SNode> = {}
  const trunk: string[] = []
  rows.forEach((row) => row && [...row].sort((a, b) => pos[a] - pos[b]).forEach((id) => trunk.push(id)))
  const X = 170
  const W = Math.max((trunk.length - 1) * X, 4 * 200)
  const x0 = -W / 2
  const step = trunk.length > 1 ? W / (trunk.length - 1) : 0
  const Y = 380
  trunk.forEach((id, i) => {
    const n = workNode(M, id, trunk.length > 1 ? x0 + i * step : 0, Y)
    if (n.t === 'team') n.r = Math.min(n.r, 12)
    n.under = true
    nodes.push(n)
    at[id] = n
  })
  const linked = (a: string, b: string): boolean => M.L.some((e) => e.from === a && e.to === b)
  for (const e of M.L) {
    const P = at[e.from]
    const Q = at[e.to]
    if (!P || !Q) continue
    const i = trunk.indexOf(e.from)
    const j = trunk.indexOf(e.to)
    if (j === i + 1 && linked(e.from, e.to))
      edges.push(edge(e.from, e.to, L_({ x: P.x + P.r + 3, y: Y }, { x: Q.x - Q.r - 3, y: Y }), 'step', { source: e.source }))
    else
      edges.push(
        edge(e.from, e.to, arc({ x: P.x, y: Y - P.r - 2 }, { x: Q.x, y: Y - Q.r - 2 }, -Math.min(90, 26 + Math.abs(j - i) * 16)), 'given', {
          label: 'given to',
          source: e.source,
        }),
      )
  }
  const xs = M.fns.map((_, i) => (i - (M.fns.length - 1) / 2) * (W / Math.max(4, M.fns.length - 1)))
  M.fns.forEach((f, i) => {
    const n = fnNode(f, xs[i], 170)
    n.under = true
    nodes.push(n)
    at[f.id] = n
  })
  if (M.person) {
    const a = at['fn:identity']
    const n = youNode(M, a ? a.x : 0, 40)
    n.under = true
    nodes.push(n)
    at[n.id] = n
  }
  const bands: Band[] = [
    { y: -4, label: 'YOU', w: W + 120 },
    { y: 120, label: 'MANAGEMENT LAYER', w: W + 120 },
    { y: 280, label: 'TEAMS AND ARTIFACTS', w: W + 120 },
  ]
  manageEdges(M, at, edges)
  // up to three function pairs drawn with their counts; the rest are in the table under the map
  const ff = M.talks
    .filter((e) => e.from.startsWith('fn:') && e.to.startsWith('fn:'))
    .sort((a, b) => (b.n ?? 0) - (a.n ?? 0))
    .slice(0, 3)
  for (const e of edges) {
    if (e.cls === 'talk' && ff.some((f) => e.from === f.from && e.to === f.to)) {
      e.weight = undefined
      e.showLabel = true
    }
  }
  return {
    kind: 'line',
    nodes,
    edges,
    bands,
    rings: [],
    at,
    hint: 'The run as one line: each team sits on the stretch leading into what it made; "given to" arcs are reads further on. Hover a function to see what it did.',
    where: '',
  }
}

const polar = (R: number, a: number): Pt => ({
  x: R * Math.cos(a),
  y: R * Math.sin(a),
})
const spread = (n: number, a0: number, a1: number): number[] =>
  n === 1 ? [(a0 + a1) / 2] : Array.from({ length: n }, (_, i) => a0 + ((a1 - a0) * i) / (n - 1))
const ringAngles = (n: number): number[] => Array.from({ length: n }, (_, i) => -Math.PI / 2 + (i * 2 * Math.PI) / n)
const sideOf = (a: number): Side => {
  const c = Math.cos(a)
  return Math.abs(c) < 0.12 ? (Math.sin(a) < 0 ? 'top' : 'bottom') : c > 0 ? 'right' : 'left'
}
function wfNode(w: MWorkflow, p: Pt, a: number): SNode {
  return {
    k: `wf:${w.id}`,
    id: `wf:${w.id}`,
    t: 'wf',
    x: p.x,
    y: p.y,
    r: 5.5,
    status: w.shown,
    label: `${w.id} · ${clip(w.label, 30)}`,
    sub: SHORT[w.shown] ?? '',
    at: sideOf(a),
  }
}
const chord = (P: Pt, Q: Pt): Path => ({
  kind: 'Q',
  p: [P, { x: ((P.x + Q.x) / 2) * 0.45, y: ((P.y + Q.y) / 2) * 0.45 }, Q],
})
const toward = (P: Pt, Q: Pt, d: number): Pt => {
  const dx = Q.x - P.x
  const dy = Q.y - P.y
  const c = Math.hypot(dx, dy) || 1
  return { x: Q.x - (dx / c) * d, y: Q.y - (dy / c) * d }
}

/** A team's orbit: the artifact it made is the sun, its workflows on a ring, what it read on the outer ring. */
function sceneTeam(M: Model, tid: string, st: SceneState): Scene {
  const T = M.by[tid]
  const art = M.made[tid]
  const nodes: SNode[] = []
  const edges: SEdge[] = []
  const rings: number[] = []
  const at: Record<string, SNode> = {}
  const tn = teamName(T.persona)
  const ws = T.workflows
    .map((w) => M.wf[w])
    .filter((w): w is MWorkflow => w !== undefined)
    .sort((a, b) => wnum(a.id) - wnum(b.id))
  const R1 = Math.max(150, ws.length * 16)
  const R2 = R1 + 140
  const sun = art ? M.by[art] : null
  const s: SNode = {
    k: art || tid,
    id: art || tid,
    t: 'sun',
    x: 0,
    y: 0,
    r: 13,
    status: sun ? sun.status : T.status,
    label: sun ? sun.label : tn,
    sub: `${plural(ws.length, 'workflow')} · ${tn}`,
  }
  nodes.push(s)
  at[s.id] = s
  rings.push(R1)
  ringAngles(ws.length).forEach((a, i) => {
    const n = wfNode(ws[i], polar(R1, a), a)
    nodes.push(n)
    at[n.id] = n
  })
  for (const w of ws) {
    const n = at[`wf:${w.id}`]
    if (w.box === art)
      edges.push(
        edge(n.id, s.id, L_(n, toward(n, s, 18)), 'makes', {
          weight: 'faint',
          label: 'makes',
        }),
      )
  }
  for (const w of ws) {
    for (const r of uniq(w.reads)) {
      const P = at[`wf:${r}`]
      const Q = at[`wf:${w.id}`]
      if (P && Q)
        edges.push(
          edge(P.id, Q.id, chord(P, Q), 'reads', {
            weight: st.chords ? 'whisper' : 'hidden',
            label: `read by ${w.id}`,
          }),
        )
    }
  }
  // what the team read: the artifacts recorded as given to its step, and the artifacts of other teams' workflows it read
  const inputs = new Map<string, string[]>()
  for (const e of M.L) if (e.to === tid && M.by[e.from].kind === 'work') inputs.set(e.from, [])
  for (const w of ws) {
    for (const r of w.reads) {
      const o = M.wf[r]
      if (o && o.team !== tid && o.box && M.by[o.box]) {
        const x = inputs.get(o.box) ?? []
        if (!x.includes(w.id)) x.push(w.id)
        inputs.set(o.box, x)
      }
    }
  }
  const ins = [...inputs.keys()].filter((id) => id !== s.id)
  if (ins.length) rings.push(R2)
  spread(ins.length, -Math.PI * 0.82, -Math.PI * 0.18).forEach((a, i) => {
    const id = ins[i]
    const A = M.by[id]
    const p = polar(R2, a)
    const mk = M.madeBy[id]
    const n: SNode = {
      k: id,
      id,
      t: 'input',
      x: p.x,
      y: p.y,
      r: 9,
      status: A.status,
      label: A.label,
      sub: mk ? teamName(M.by[mk].persona) : 'every team reads it',
      at: 'top',
    }
    nodes.push(n)
    at[id] = n
    const rd = inputs.get(id) ?? []
    if (rd.length)
      for (const w of rd)
        edges.push(
          edge(id, `wf:${w}`, arc(n, at[`wf:${w}`], 30), 'reads', {
            label: `${w} read it`,
          }),
        )
    else
      edges.push(
        edge(id, s.id, L_({ x: n.x, y: n.y + 11 }, toward(n, s, 24)), 'spoke', {
          label: id === 'work:charter' ? 'every workflow reads the charter' : 'given to the team',
        }),
      )
  })
  return {
    kind: 'solar',
    nodes,
    edges,
    bands: [],
    rings,
    at,
    where: `${tn} (team)`,
    hint: 'Click a workflow to light what it read and what read it, again to open its orbit; click an artifact to open its orbit.',
  }
}

/** An artifact's orbit: its files inside, the workflows that made it, and the teams and functions that touch it outside. */
function sceneArt(M: Model, aid: string): Scene {
  const A = M.by[aid]
  const nodes: SNode[] = []
  const edges: SEdge[] = []
  const rings: number[] = []
  const at: Record<string, SNode> = {}
  const files = A.files
  const ws = Object.values(M.wf)
    .filter((w) => w.box === aid)
    .sort((a, b) => wnum(a.id) - wnum(b.id))
  const s: SNode = {
    k: aid,
    id: aid,
    t: 'sun',
    x: 0,
    y: 0,
    r: 13,
    status: A.status,
    label: A.label,
    sub: [files.length ? plural(files.length, 'file') : '', plural(ws.length, 'workflow')].filter(Boolean).join(' · '),
  }
  nodes.push(s)
  at[aid] = s
  const F = files.slice(0, 18)
  const RF = Math.max(96, F.length * 11)
  const RW = RF + Math.max(110, ws.length * 9)
  const RO = RW + 140
  if (F.length) {
    rings.push(RF)
    ringAngles(F.length).forEach((a, i) => {
      const p = polar(RF, a)
      const f = F[i]
      const n: SNode = {
        k: `file:${f}`,
        id: `file:${f}`,
        t: 'file',
        x: p.x,
        y: p.y,
        r: 6,
        status: 'idle',
        label: f.split('/').pop() ?? f,
        sub: '',
        at: sideOf(a),
      }
      nodes.push(n)
      at[n.id] = n
      edges.push(edge(n.id, aid, L_(p, toward(p, s, 16)), 'part', { label: 'part of' }))
    })
  }
  if (ws.length) {
    rings.push(RW)
    ringAngles(ws.length).forEach((a0, i) => {
      const a = a0 + Math.PI / ws.length
      const n = wfNode(ws[i], polar(RW, a), a)
      nodes.push(n)
      at[n.id] = n
      edges.push(
        edge(n.id, aid, L_(n, toward(n, s, 18)), 'makes', {
          weight: 'faint',
          label: 'makes',
        }),
      )
    })
  }
  // who made it (the team), who read it (later teams), which function acted on it: all from recorded lines
  const outer: Array<{
    id: string
    rel: string
    dir: 'in' | 'out'
    fn?: boolean
  }> = []
  const mk = M.madeBy[aid]
  if (mk) outer.push({ id: mk, rel: 'made it', dir: 'in' })
  for (const e of M.L)
    if (e.from === aid && M.by[e.to].kind === 'engine')
      outer.push({
        id: e.to,
        rel: e.kind === 'handoff' ? 'given to' : 'read it next',
        dir: 'out',
      })
  for (const e of M.acts) if (e.to === aid && M.by[e.from].kind === 'function') outer.push({ id: e.from, rel: actLabel(e), dir: 'in', fn: true })
  const span = Math.min(Math.PI * 0.85, 0.5 * (outer.length - 1))
  if (outer.length) {
    rings.push(RO)
    spread(outer.length, -span, span).forEach((t, i) => {
      const o = outer[i]
      if (at[o.id]) return
      const a = t - Math.PI / 2
      const p = polar(RO, a)
      const n = o.fn ? fnNode(M.by[o.id], p.x, p.y) : workNode(M, o.id, p.x, p.y)
      n.at = sideOf(a)
      nodes.push(n)
      at[o.id] = n
      const P = o.dir === 'in' ? n : s
      const Q = o.dir === 'in' ? s : n
      edges.push(
        edge(P.id, Q.id, arc(toward(Q, P, P === s ? 20 : 15), toward(P, Q, Q === s ? 22 : 17), 24), o.fn ? 'acts' : o.dir === 'in' ? 'makes' : 'reads', {
          label: o.rel,
          showLabel: true,
        }),
      )
    })
  }
  const more = files.length - F.length
  return {
    kind: 'solar',
    nodes,
    edges,
    bands: [],
    rings,
    at,
    where: `${A.label} (artifact)${more > 0 ? ` · ${more} more files in the panel` : ''}`,
    hint: 'Files inside, the workflows that made it on the next ring, and the teams and functions that touch it outside. Which workflow wrote which file is not recorded, so no line says so.',
  }
}

/** A workflow's orbit: what it read on the left, what read it on the right, its team above, its artifact below. */
function sceneWf(M: Model, wid: string): Scene {
  const w = M.wf[wid]
  const nodes: SNode[] = []
  const edges: SEdge[] = []
  const at: Record<string, SNode> = {}
  const s: SNode = {
    k: `wf:${wid}`,
    id: `wf:${wid}`,
    t: 'sun',
    x: 0,
    y: 0,
    r: 12,
    status: w.shown,
    label: `${wid} · ${w.label}`,
    sub: `${words(w.shown)}${w.checks.run ? ` · ${w.checks.passed}/${w.checks.run} checks` : ''}`,
  }
  nodes.push(s)
  at[s.id] = s
  // a workflow is drawn once: not itself on either side, and one that both reads it and is read by it sits on the left with a line each way
  const reads = uniq(w.reads).filter((r) => M.wf[r] && r !== wid)
  const R = Math.max(220, Math.max(reads.length, uniq(w.readBy).length) * 34)
  spread(reads.length, Math.PI * 0.72, Math.PI * 1.28).forEach((a, i) => {
    const n = wfNode(M.wf[reads[i]], polar(R, a), a)
    n.at = 'left'
    nodes.push(n)
    at[n.id] = n
    edges.push(
      edge(n.id, s.id, arc(n, toward(n, s, 20), 18), 'reads', {
        label: `read by ${wid}`,
      }),
    )
  })
  const back = uniq(w.readBy).filter((r) => M.wf[r] && r !== wid && at[`wf:${r}`])
  for (const r of back) {
    const n = at[`wf:${r}`]
    edges.push(edge(s.id, n.id, arc(s, toward(s, n, 20), -18), 'reads', { label: `read by ${r}` }))
  }
  const readBy = uniq(w.readBy).filter((r) => M.wf[r] && r !== wid && !at[`wf:${r}`])
  spread(readBy.length, -Math.PI * 0.28, Math.PI * 0.28).forEach((a, i) => {
    const o = M.wf[readBy[i]]
    if (!o) return
    const n = wfNode(o, polar(R, a), a)
    n.at = 'right'
    nodes.push(n)
    at[n.id] = n
    edges.push(
      edge(s.id, n.id, arc(toward(n, s, 20), n, 18), 'reads', {
        label: `read by ${o.id}`,
      }),
    )
  })
  if (w.team && M.by[w.team]) {
    const p = polar(R * 0.62, -Math.PI / 2)
    const n = workNode(M, w.team, p.x, p.y)
    n.at = 'top'
    nodes.push(n)
    at[n.id] = n
    edges.push(edge(n.id, s.id, L_({ x: p.x, y: p.y + n.r + 2 }, { x: 0, y: -s.r - 5 }), 'spoke', { label: 'runs it', showLabel: true }))
  }
  if (w.box && M.by[w.box]) {
    const p = polar(R * 0.62, Math.PI / 2)
    const n = workNode(M, w.box, p.x, p.y)
    n.at = 'bottom'
    nodes.push(n)
    at[n.id] = n
    edges.push(edge(s.id, n.id, L_({ x: 0, y: s.r + 5 }, { x: p.x, y: p.y - n.r * 0.86 - 4 }), 'makes', { label: 'makes', showLabel: true }))
  }
  if (M.by['work:charter'] && !at['work:charter']) {
    const cp = polar(R * 0.75, Math.PI * 0.62)
    const ch = workNode(M, 'work:charter', cp.x, cp.y)
    ch.at = 'left'
    nodes.push(ch)
    at[ch.id] = ch
    edges.push(
      edge(ch.id, s.id, arc(ch, toward(ch, s, 20), 20), 'spoke', {
        label: 'every workflow reads the charter',
      }),
    )
  }
  return {
    kind: 'solar',
    nodes,
    edges,
    bands: [],
    rings: [R],
    at,
    where: `${wid} · ${w.label} (workflow)${w.box ? '' : ' · not placed on an artifact'}`,
    hint: 'What it read on the left, what read it on the right, the team that ran it above and what it made below. Click any of them to light it, again to open its orbit.',
  }
}

/** The scene for the Map's state: an orbit when one is open, else the Tree or the Line. */
export function buildScene(M: Model, st: SceneState): Scene {
  const o = st.solar
  if (o?.kind === 'team' && M.by[o.id]) return sceneTeam(M, o.id, st)
  if (o?.kind === 'art' && M.by[o.id]) return sceneArt(M, o.id)
  if (o?.kind === 'wf' && M.wf[o.id]) return sceneWf(M, o.id)
  return st.view === 'line' ? sceneLine(M) : sceneTree(M, st)
}

/** What opening a node's orbit opens: a workflow, a team, or an artifact. */
export function solarOf(M: Model, id: string): Solar {
  if (id.startsWith('wf:')) return { kind: 'wf', id: id.slice(3) }
  return M.by[id]?.kind === 'engine' ? { kind: 'team', id } : { kind: 'art', id }
}

/* --------------------------------------------------------------- geometry --------------------------------------------------------------- */

/** The point at `t` (0..1) along a line. */
export function pointAt(path: Path, t: number): Pt {
  const p = path.p
  const u = 1 - t
  if (path.kind === 'L') return { x: p[0].x * u + p[1].x * t, y: p[0].y * u + p[1].y * t }
  if (path.kind === 'Q')
    return {
      x: u * u * p[0].x + 2 * u * t * p[1].x + t * t * p[2].x,
      y: u * u * p[0].y + 2 * u * t * p[1].y + t * t * p[2].y,
    }
  return {
    x: u * u * u * p[0].x + 3 * u * u * t * p[1].x + 3 * u * t * t * p[2].x + t * t * t * p[3].x,
    y: u * u * u * p[0].y + 3 * u * u * t * p[1].y + 3 * u * t * t * p[2].y + t * t * t * p[3].y,
  }
}
/** The line as points to draw (a straight line is its two ends). */
export function sample(path: Path, n = 28): Pt[] {
  if (path.kind === 'L') return path.p
  return Array.from({ length: n + 1 }, (_, i) => pointAt(path, i / n))
}

/** The drawing's extent, from the layout (labels counted), for Fit. */
export function sceneBox(sc: Scene): {
  x: number
  y: number
  width: number
  height: number
} {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const add = (a: number, b: number, c: number, d: number): void => {
    x0 = Math.min(x0, a)
    y0 = Math.min(y0, b)
    x1 = Math.max(x1, c)
    y1 = Math.max(y1, d)
  }
  for (const n of sc.nodes) {
    const w = Math.max(n.label.length, n.sub.length) * 6.6
    const r = (n.r || 8) + 8
    const at = n.under || n.t === 'sun' ? 'bottom' : (n.at ?? 'bottom')
    add(
      n.x - r - (at === 'left' ? w : at === 'right' ? 0 : w / 2),
      n.y - r - (at === 'top' ? 34 : 0),
      n.x + r + (at === 'right' ? w : at === 'left' ? 0 : w / 2),
      n.y + r + (at === 'bottom' ? 34 : 0),
    )
  }
  for (const b of sc.bands) add(-b.w / 2 - 40, b.y - 4, b.w / 2 + 40, b.y + 18)
  for (const R of sc.rings) add(-R, -R, R, R)
  if (x0 === Infinity) return { x: -100, y: -100, width: 200, height: 200 }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/** Never cut a label: one line, or two split at the space nearest the middle. */
export function wrap(t: string, n: number): string[] {
  if (t.length <= n) return [t]
  const w = t.split(' ')
  let best: [string, string, number] | null = null
  for (let i = 1; i < w.length; i++) {
    const x = w.slice(0, i).join(' ')
    const y = w.slice(i).join(' ')
    const m = Math.max(x.length, y.length)
    if (!best || m < best[2]) best = [x, y, m]
  }
  return best ? [best[0], best[1]] : [t]
}
