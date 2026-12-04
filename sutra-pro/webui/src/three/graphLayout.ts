/** graphLayout — the pure core of the Workflow graph and Org chart SVG views (TS port of the
 *  old sutra_app/ui/static/js/graph_layout.js; docs/design/ui.md 6.1, 7, 10).
 *
 *  It turns the orchestrator's GraphView into a tree plus cross links (`validate`), lays the tree
 *  out on a page (`layout`) and says what changed between two versions (`diff`). Nothing here
 *  touches the DOM, the clock or randomness, so the same input gives the same picture and a live
 *  update never reshuffles it. Bad data never throws: a node or link that cannot be drawn is
 *  dropped (or re-parented to the root) and a sentence in `warnings` says why. The one exception
 *  is a value that is not a graph at all (`validate` / `forest` callers throw a TypeError), so a
 *  view can keep its last good picture (X5). */

export type NodeKind = 'root' | 'department' | 'division' | 'function' | 'step'
export type NodeStatus =
  | 'idle'
  | 'running'
  | 'waiting'
  | 'waiting_on_you'
  | 'fault'
  | 'filed'
  | 'done_unchecked'
  | 'left_open'
  | 'not_made'

/** One graph node after `validate` / `forest`: the server's fields plus the `parent` the tree gave it. */
export interface TreeNode {
  id: string
  kind: NodeKind
  label: string
  status: NodeStatus
  detail: string
  parent: string | null
  chat_session_id: string | null
  org_node_id: string | null
  dept_id: string | null
  task_id: string | null
  fn: string | null
  step_ref: string | null
  version: number | null
  meta: Record<string, unknown>
}

export interface CrossLink {
  from: string
  to: string
  kind: string
  label: string
}
export interface TreeLink {
  from: string
  to: string
  kind: 'contains' | 'has_function' | 'has_step'
}
export interface Graph {
  nodes: TreeNode[]
  links: TreeLink[]
  cross: CrossLink[]
}

export interface LaidNode extends TreeNode {
  depth: number
  x: number
  y: number
  w: number
  h: number
}
export interface LaidLink {
  from: string
  to: string
  d: string
  x1: number
  y1: number
  x2: number
  y2: number
}
export interface LaidEdge {
  id: string
  from: string
  to: string
  kind: string
  label: string
  d: string
  loop: boolean
  lx: number
  ly: number
  x1: number
  y1: number
  x2: number
  y2: number
}
export interface Layout {
  nodes: LaidNode[]
  links: LaidLink[]
  edges: LaidEdge[]
  width: number
  height: number
  warnings: string[]
}

/* ---------------- vocabulary ---------------- */
export const STATUSES: readonly NodeStatus[] = [
  'idle',
  'running',
  'waiting',
  'waiting_on_you',
  'fault',
  'filed',
  'done_unchecked',
  'left_open',
  'not_made',
]
const ARCHIVED = 'archived'
const ROOT_NAME = 'Your org' // the stored "Root" reads to the owner as their organisation
export const rootLabel = (kind: string, label: string): string =>
  kind === 'root' && /^\s*root\s*$/i.test(label) ? ROOT_NAME : label
export const KINDS: readonly NodeKind[] = ['root', 'department', 'division', 'function', 'step']
const TREE_KINDS: readonly string[] = ['contains', 'has_function', 'has_step']
const SIZES: Record<NodeKind, { w: number; h: number }> = {
  root: { w: 96, h: 34 },
  department: { w: 168, h: 54 },
  division: { w: 150, h: 46 },
  function: { w: 168, h: 50 },
  step: { w: 140, h: 40 },
}
const DEFAULTS = { pad: 40, slot: 178, rowGap: 78, maxRise: 60 }
const PORT_GAP = 12
const PORT_MARGIN = 10
const ARC_FLOOR = 2

const STATUS_SET = new Set<string>(STATUSES)
const KIND_SET = new Set<string>(KINDS)
const TREE_SET = new Set<string>(TREE_KINDS)

/* ---------------- small helpers ---------------- */
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const finite = Number.isFinite
const text = (v: unknown): string => (typeof v === 'string' ? v : finite(v as number) ? String(v) : '')
const idOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const positive = (v: unknown): v is number => finite(v as number) && (v as number) > 0
const nonNegative = (v: unknown): v is number => finite(v as number) && (v as number) >= 0
const round1 = (n: number): number => Math.round(n * 10) / 10
const num = (n: number): string => String(round1(n))
const point = (x: number, y: number): string => num(x) + ',' + num(y)
const quote = (s: string): string => '"' + s + '"'
const linkKey = (kind: string, from: string, to: string): string => JSON.stringify([kind, from, to])
const largest = (list: number[]): number => list.reduce((a, b) => Math.max(a, b), list[0])
const smallest = (list: number[]): number => list.reduce((a, b) => Math.min(a, b), list[0])
const cubic = (px: number, py: number, c1x: number, c1y: number, c2x: number, c2y: number, qx: number, qy: number): string =>
  'M' + point(px, py) + ' C' + point(c1x, c1y) + ' ' + point(c2x, c2y) + ' ' + point(qx, qy)

/* ---------------- the tree ---------------- */
interface ForestResult {
  nodes: TreeNode[]
  roots: string[]
  children: Map<string, string[]>
  order: string[]
  depth: Map<string, number>
  warnings: string[]
}

function indexNodes<T extends { id?: unknown }>(list: T[], warnings: string[]): T[] {
  const seen = new Set<string>()
  const kept: T[] = []
  list.forEach((n, i) => {
    const id = isObj(n) && typeof n.id === 'string' ? n.id : ''
    if (id === '') {
      warnings.push('node ' + (i + 1) + ' has no id and is not drawn')
      return
    }
    if (seen.has(id)) {
      warnings.push('node ' + quote(id) + ' appears twice; the later one is not drawn')
      return
    }
    seen.add(id)
    kept.push(n)
  })
  return kept
}

function cutLoops(list: TreeNode[], parent: Map<string, string | null>, warnings: string[]): void {
  const settled = new Set<string>()
  list.forEach((n) => {
    const walk: string[] = []
    const onWalk = new Set<string>()
    let cur: string | null = n.id
    while (cur !== null && !settled.has(cur) && !onWalk.has(cur)) {
      onWalk.add(cur)
      walk.push(cur)
      cur = parent.get(cur) ?? null
    }
    if (cur !== null && onWalk.has(cur)) {
      const from = walk.indexOf(cur)
      const ring = walk.filter((_id, i) => i >= from)
      const lowest = ring.slice().sort()[0]
      parent.set(lowest, null)
      warnings.push('nodes ' + ring.map(quote).join(', ') + " are each other's parents; " + quote(lowest) + ' is drawn as a root')
    }
    walk.forEach((id) => settled.add(id))
  })
}

/** forest(nodes): the tree in the `parent` fields of `nodes`, made safe. Iterative, so a very deep
 *  chain cannot overflow the stack. Throws TypeError only when the argument is not an array. */
export function forest(items: TreeNode[]): ForestResult {
  if (!Array.isArray(items)) throw new TypeError('GraphLayout.forest: nodes must be an array')
  const warnings: string[] = []
  const list = indexNodes(items, warnings)
  const ids = new Set(list.map((n) => n.id))
  const parent = new Map<string, string | null>()
  list.forEach((n) => {
    let p = idOrNull(n.parent)
    if (p === n.id) {
      warnings.push('node ' + quote(n.id) + ' is its own parent; it is drawn as a root')
      p = null
    } else if (p !== null && !ids.has(p)) {
      warnings.push('node ' + quote(n.id) + ' names parent ' + quote(p) + ', which is not drawn; it is drawn as a root')
      p = null
    }
    parent.set(n.id, p)
  })
  cutLoops(list, parent, warnings)
  const children = new Map<string, string[]>(list.map((n) => [n.id, []]))
  const roots: string[] = []
  list.forEach((n) => {
    const p = parent.get(n.id) ?? null
    if (p === null) roots.push(n.id)
    else children.get(p)!.push(n.id)
  })
  const order: string[] = []
  const depth = new Map<string, number>()
  const stack: Array<[string, number]> = roots.slice().reverse().map((id) => [id, 0])
  while (stack.length) {
    const [id, level] = stack.pop() as [string, number]
    order.push(id)
    depth.set(id, level)
    const kids = children.get(id)!
    for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], level + 1])
  }
  return { nodes: list.map((n) => ({ ...n, parent: parent.get(n.id) ?? null })), roots, children, order, depth, warnings }
}

/* ---------------- validate ---------------- */
export interface WireNode {
  id?: unknown
  kind?: unknown
  label?: unknown
  status?: unknown
  detail?: unknown
  chat_session_id?: unknown
  org_node_id?: unknown
  dept_id?: unknown
  task_id?: unknown
  fn?: unknown
  step_ref?: unknown
  version?: unknown
  meta?: unknown
}
export interface WireEdge {
  src?: unknown
  dst?: unknown
  kind?: unknown
  label?: unknown
}
export interface GraphViewWire {
  version?: number
  chart_version?: number
  nodes?: WireNode[]
  edges?: WireEdge[]
}

/** validate(graphView) -> {graph, warnings}. Never throws except when the value is not a graph. */
export function validate(view: GraphViewWire): { graph: Graph; warnings: string[] } {
  if (!isObj(view) || !Array.isArray(view.nodes)) {
    throw new TypeError('GraphLayout.validate: the graph must be an object with a nodes array')
  }
  if (view.edges !== undefined && view.edges !== null && !Array.isArray(view.edges)) {
    throw new TypeError('GraphLayout.validate: edges must be an array')
  }
  const warnings: string[] = []
  const archived = new Set<string>()
  const nodes: TreeNode[] = []
  indexNodes(view.nodes, warnings).forEach((n) => {
    if (n.status === ARCHIVED) {
      archived.add(n.id as string)
      return
    }
    let status = n.status as string
    if (!STATUS_SET.has(status)) {
      warnings.push('node ' + quote(n.id as string) + ' has status ' + quote(text(status)) + '; it is drawn as idle')
      status = 'idle'
    }
    let kind = n.kind as string
    if (!KIND_SET.has(kind)) {
      warnings.push('node ' + quote(n.id as string) + ' has kind ' + quote(text(kind)) + '; it is drawn as a step')
      kind = 'step'
    }
    nodes.push({
      id: n.id as string,
      kind: kind as NodeKind,
      label: rootLabel(kind, text(n.label).trim() === '' ? (n.id as string) : text(n.label)),
      status: status as NodeStatus,
      detail: text(n.detail),
      parent: null,
      chat_session_id: idOrNull(n.chat_session_id),
      org_node_id: idOrNull(n.org_node_id),
      dept_id: idOrNull(n.dept_id),
      task_id: idOrNull(n.task_id),
      fn: idOrNull(n.fn),
      step_ref: idOrNull(n.step_ref),
      version: finite(n.version as number) ? (n.version as number) : null,
      meta: isObj(n.meta) ? n.meta : {},
    })
  })

  const byId = new Map(nodes.map((n) => [n.id, n]))
  const treeKind = new Map<string, TreeLink['kind']>()
  const cross: CrossLink[] = []
  const seenCross = new Set<string>()
  ;(view.edges ?? []).forEach((e, i) => {
    const src = isObj(e) && typeof e.src === 'string' ? e.src : ''
    const dst = isObj(e) && typeof e.dst === 'string' ? e.dst : ''
    if (src === '' || dst === '') {
      warnings.push('link ' + (i + 1) + ' has no source or no target and is not drawn')
      return
    }
    if (archived.has(src) || archived.has(dst)) return
    let kind = typeof e.kind === 'string' ? e.kind : ''
    if (kind === '') {
      warnings.push('link ' + quote(src) + ' -> ' + quote(dst) + ' has no kind; it is drawn as a plain link')
      kind = 'step'
    }
    const label = 'link ' + quote(src) + ' -> ' + quote(dst) + ' (' + kind + ')'
    if (!byId.has(src) || !byId.has(dst)) {
      warnings.push(label + ' names a node that is not in the graph and is not drawn')
      return
    }
    if (src === dst) {
      warnings.push(label + ' joins a node to itself and is not drawn')
      return
    }
    if (TREE_SET.has(kind)) {
      if (treeKind.has(dst)) {
        warnings.push(label + ' gives ' + quote(dst) + ' a second parent; ' + quote(byId.get(dst)!.parent ?? '') + ' stays')
        return
      }
      byId.get(dst)!.parent = src
      treeKind.set(dst, kind as TreeLink['kind'])
      return
    }
    const key = linkKey(kind, src, dst)
    if (seenCross.has(key)) {
      warnings.push(label + ' appears twice; the later one is not drawn')
      return
    }
    seenCross.add(key)
    cross.push({ from: src, to: dst, kind, label: text(e.label) })
  })

  const tree = forest(nodes)
  const links: TreeLink[] = tree.nodes
    .filter((n) => n.parent !== null)
    .map((n) => ({ from: n.parent as string, to: n.id, kind: treeKind.get(n.id) ?? 'contains' }))
  return { graph: { nodes: tree.nodes, links, cross }, warnings: warnings.concat(tree.warnings) }
}

/* ---------------- layout ---------------- */
interface LayoutOpts {
  pad?: number
  slot?: number
  rowGap?: number
  maxRise?: number
  sizes?: Partial<Record<NodeKind, { w?: number; h?: number }>>
}
function settings(opts?: LayoutOpts): { pad: number; slot: number; rowGap: number; maxRise: number; sizes: Record<NodeKind, { w: number; h: number }> } {
  const o = isObj(opts) ? (opts as LayoutOpts) : {}
  const sizes = {} as Record<NodeKind, { w: number; h: number }>
  KINDS.forEach((kind) => {
    const given = isObj(o.sizes) && isObj(o.sizes[kind]) ? (o.sizes[kind] as { w?: number; h?: number }) : {}
    sizes[kind] = { w: positive(given.w) ? (given.w as number) : SIZES[kind].w, h: positive(given.h) ? (given.h as number) : SIZES[kind].h }
  })
  return {
    pad: nonNegative(o.pad) ? (o.pad as number) : DEFAULTS.pad,
    slot: positive(o.slot) ? (o.slot as number) : DEFAULTS.slot,
    rowGap: nonNegative(o.rowGap) ? (o.rowGap as number) : DEFAULTS.rowGap,
    maxRise: nonNegative(o.maxRise) ? (o.maxRise as number) : DEFAULTS.maxRise,
    sizes,
  }
}

interface Port {
  join: Join
  index: number
  source: boolean
  other: number
  arc: boolean
}
interface Join {
  from: string
  to: string
  kind: string
  label: string
  a: Placed
  b: Placed
  arc: boolean
  fromSide: 'top' | 'bottom'
  toSide: 'top' | 'bottom'
  fromOffset?: number
  toOffset?: number
}
interface Placed {
  n: LaidNode
  cx: number
}

function assignPorts(ports: Map<string, { node: Placed; list: Port[] }>): void {
  ports.forEach(({ node, list }) => {
    ;([
      [list.filter((p) => p.other >= node.cx), false],
      [list.filter((p) => p.other < node.cx), true],
    ] as Array<[Port[], boolean]>).forEach(([group, left]) => {
      const reach = (p: Port): number => Math.abs(p.other - node.cx)
      const order = (p: Port): number => (p.arc ? -reach(p) : reach(p))
      group.sort((p, q) => order(p) - order(q) || (!p.arc && left ? q.index - p.index : 0))
      const gap = Math.min(PORT_GAP, Math.max(0, node.n.w / 2 - PORT_MARGIN) / group.length)
      group.forEach((p, rank) => {
        if (p.source) p.join.fromOffset = (left ? -1 : 1) * (rank + 1) * gap
        else p.join.toOffset = (left ? -1 : 1) * (rank + 1) * gap
      })
    })
  })
}

/** layout(graph, opts) -> {nodes, links, edges, width, height, warnings}. */
export function layout(graph: Graph, opts?: LayoutOpts): Layout {
  const o = settings(opts)
  const g = isObj(graph) ? graph : ({} as Graph)
  const tree = forest(Array.isArray(g.nodes) ? g.nodes : [])
  const warnings = tree.warnings.slice()
  const byId = new Map(tree.nodes.map((n) => [n.id, n]))
  const sizeOf = (kind: string): { w: number; h: number } => (kind in o.sizes ? o.sizes[kind as NodeKind] : o.sizes.step)

  const pitch = largest(tree.nodes.map((n) => sizeOf(n.kind).h)) + o.rowGap

  const slotOf = new Map<string, number>()
  let next = 0
  tree.order.forEach((id) => {
    if (tree.depth.get(id) === 0) next += 1
    if (tree.children.get(id)!.length === 0) slotOf.set(id, next++)
  })
  tree.order
    .slice()
    .reverse()
    .forEach((id) => {
      const kids = tree.children.get(id)!
      if (kids.length > 0) slotOf.set(id, (slotOf.get(kids[0])! + slotOf.get(kids[kids.length - 1])!) / 2)
    })

  const middle = (id: string): number => slotOf.get(id)! * o.slot
  const shift = o.pad - smallest(tree.order.map((id) => middle(id) - sizeOf(byId.get(id)!.kind).w / 2))

  const placed = new Map<string, Placed>()
  const nodes: LaidNode[] = tree.order.map((id) => {
    const size = sizeOf(byId.get(id)!.kind)
    const depth = tree.depth.get(id)!
    const cx = middle(id) + shift
    const n: LaidNode = {
      ...byId.get(id)!,
      depth,
      x: round1(cx - size.w / 2),
      y: round1(o.pad + depth * pitch),
      w: size.w,
      h: size.h,
    }
    placed.set(id, { n, cx })
    return n
  })
  const width = nodes.length === 0 ? 2 * o.pad : largest(nodes.map((n) => n.x + n.w)) + o.pad
  const height = nodes.length === 0 ? 2 * o.pad : largest(nodes.map((n) => n.y + n.h)) + o.pad

  const links: LaidLink[] = nodes
    .filter((n) => n.parent !== null)
    .map((n) => {
      const a = placed.get(n.parent as string)!
      const b = placed.get(n.id)!
      const x1 = a.cx
      const y1 = a.n.y + a.n.h
      const x2 = b.cx
      const y2 = b.n.y
      const mid = (y1 + y2) / 2
      return { from: n.parent as string, to: n.id, d: cubic(x1, y1, x1, mid, x2, mid, x2, y2), x1: round1(x1), y1: round1(y1), x2: round1(x2), y2: round1(y2) }
    })

  const joins: Join[] = []
  const seen = new Set<string>()
  ;(Array.isArray(g.cross) ? g.cross : []).forEach((e) => {
    const from = isObj(e) && typeof e.from === 'string' ? e.from : ''
    const to = isObj(e) && typeof e.to === 'string' ? e.to : ''
    const kind = isObj(e) && typeof e.kind === 'string' && e.kind !== '' ? e.kind : 'step'
    const label = 'link ' + quote(from) + ' -> ' + quote(to) + ' (' + kind + ')'
    const a = placed.get(from)
    const b = placed.get(to)
    if (!a || !b) {
      warnings.push(label + ' names a node that is not drawn and is skipped')
      return
    }
    if (a === b) {
      warnings.push(label + ' joins a node to itself and is skipped')
      return
    }
    const key = linkKey(kind, from, to)
    if (seen.has(key)) {
      warnings.push(label + ' appears twice; the later one is skipped')
      return
    }
    seen.add(key)
    const rows = Math.sign(b.n.depth - a.n.depth)
    joins.push({ from, to, kind, label: text(e.label), a, b, arc: rows === 0, fromSide: rows > 0 ? 'bottom' : 'top', toSide: rows < 0 ? 'bottom' : 'top' })
  })

  const ports = new Map<string, { node: Placed; list: Port[] }>()
  const addPort = (box: Placed, side: string, port: Port): void => {
    const key = JSON.stringify([box.n.id, side])
    if (!ports.has(key)) ports.set(key, { node: box, list: [] })
    ports.get(key)!.list.push(port)
  }
  joins.forEach((join, index) => {
    addPort(join.a, join.fromSide, { join, index, source: true, other: join.b.cx, arc: join.arc })
    addPort(join.b, join.toSide, { join, index, source: false, other: join.a.cx, arc: join.arc })
  })
  assignPorts(ports)

  const edges: LaidEdge[] = joins.map((join) => {
    const x1 = join.a.cx + (join.fromOffset ?? 0)
    const y1 = join.fromSide === 'top' ? join.a.n.y : join.a.n.y + join.a.n.h
    const x2 = join.b.cx + (join.toOffset ?? 0)
    const y2 = join.toSide === 'top' ? join.b.n.y : join.b.n.y + join.b.n.h
    let d: string
    let ly: number
    if (join.arc) {
      const rise = Math.max(0, Math.min(o.maxRise, 0.3 * Math.abs(x2 - x1), y1 - ARC_FLOOR))
      const lift = (rise * 4) / 3
      d = cubic(x1, y1, x1, y1 - lift, x2, y2 - lift, x2, y2)
      ly = y1 - rise
    } else {
      const mid = (y1 + y2) / 2
      d = cubic(x1, y1, x1, mid, x2, mid, x2, y2)
      ly = mid
    }
    return {
      id: join.kind + ':' + join.from + '>' + join.to,
      from: join.from,
      to: join.to,
      kind: join.kind,
      label: join.label,
      d,
      loop: seen.has(linkKey(join.kind, join.to, join.from)),
      lx: round1((x1 + x2) / 2),
      ly: round1(ly),
      x1: round1(x1),
      y1: round1(y1),
      x2: round1(x2),
      y2: round1(y2),
    }
  })

  return { nodes, links, edges, width: round1(width), height: round1(height), warnings }
}

/* ---------------- diff ---------------- */
export interface Diff {
  added: string[]
  removed: string[]
  status: Array<{ id: string; from: string; to: string }>
}
/** diff(prev, next): what changed between two graphs (anything with a nodes[] of {id, status}). */
export function diff(prev: { nodes?: Array<{ id?: unknown; status?: unknown }> } | null | undefined, next: { nodes?: Array<{ id?: unknown; status?: unknown }> }): Diff {
  const byId = (graph: { nodes?: Array<{ id?: unknown; status?: unknown }> } | null | undefined): Map<string, { id: string; status: string }> => {
    const map = new Map<string, { id: string; status: string }>()
    ;(isObj(graph) && Array.isArray(graph.nodes) ? graph.nodes : []).forEach((n) => {
      if (isObj(n) && typeof n.id === 'string' && !map.has(n.id)) map.set(n.id, { id: n.id, status: text(n.status) })
    })
    return map
  }
  const before = byId(prev)
  const after = byId(next)
  const added: string[] = []
  const removed: string[] = []
  const status: Array<{ id: string; from: string; to: string }> = []
  after.forEach((n, id) => {
    if (!before.has(id)) added.push(id)
    else if (before.get(id)!.status !== n.status) status.push({ id, from: before.get(id)!.status, to: n.status })
  })
  before.forEach((_n, id) => {
    if (!after.has(id)) removed.push(id)
  })
  return { added, removed, status }
}

export const SIZES_BY_KIND = SIZES
