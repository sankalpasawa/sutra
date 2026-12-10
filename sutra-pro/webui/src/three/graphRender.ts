/** graphRender — the pure look + words of the SVG graph (TS port of the old graph_render.js +
 *  the sentenceOf helper from graph_view.js). No DOM: it returns the status look (stroke, fill,
 *  dash, badge, ring), the status words, the box chip text, the header summary and the one
 *  screen-reader sentence on what changed. The Three.js scenes (WorkflowScene, OrgChartScene) and the
 *  one 2D fallback (components/graph/WorkflowGraph2D) turn these into pictures. Colours are CSS variables (mapped to this app's tokens), so the themes need no
 *  code here. */
import { diff, forest, type Graph, type TreeNode } from './graphLayout'

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const finite = Number.isFinite
const text = (v: unknown): string => (typeof v === 'string' ? v : finite(v as number) ? String(v) : '')
const round1 = (n: number): number => Math.round(n * 10) / 10
const clean = (v: unknown): string =>
  text(v)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const count = (v: unknown): number => (finite(v as number) ? Math.max(0, Math.floor(v as number)) : 0)
const group = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const unit = (n: number, one: string, many: string): string => group(n) + ' ' + (n === 1 ? one : many)
const DOT = ' · '
const ELLIPSIS = '…'

/* ---------------- words ---------------- */
export const PERSONA: Record<string, string> = {
  identity: 'Client Lead',
  adaptation: 'Strategist',
  priority: 'Prioritiser',
  coordination: 'Scheduler',
  audit: 'Quality Reviewer',
}
const KIND_WORDS: Record<string, string> = { root: 'root', department: 'team', division: 'division', function: 'function', step: 'step' }
const FUNCTION_WORDS: Record<string, string> = {
  filed: 'filed and checked',
  done_unchecked: 'done · checks did not pass',
  running: 'running now',
  left_open: 'left open',
  waiting_on_you: 'waiting on you',
  not_made: 'not made',
  fault: 'blocked',
  idle: 'idle',
}
const OTHER_WORDS: Record<string, string> = {
  filed: 'filed',
  done_unchecked: 'done · checks did not pass',
  running: 'running now',
  left_open: 'left open',
  waiting: 'waiting',
  waiting_on_you: 'waiting on you',
  fault: 'fault',
  not_made: 'not made',
  idle: '',
}

export const kindWord = (kind: string): string => (kind in KIND_WORDS ? KIND_WORDS[kind] : KIND_WORDS.step)

function whoWord(waitOn: unknown): string {
  if (typeof waitOn === 'string' && waitOn in PERSONA) return PERSONA[waitOn]
  return clean(waitOn) || 'someone'
}

/** The words under a node. An unknown status is idle; a waiting function names who it waits on, and plain "waiting" when it names no one (a quiet run, D621). */
export function statusWord(status: string, kind: string, waitOn?: unknown): string {
  const known = status in OTHER_WORDS ? status : 'idle'
  if (kind !== 'function') return OTHER_WORDS[known]
  return known === 'waiting' ? (clean(waitOn) === '' ? OTHER_WORDS.waiting : 'waiting on ' + whoWord(waitOn)) : FUNCTION_WORDS[known]
}

/* ---------------- the status look ---------------- */
// This app's tokens (tokens.css): --green ok, --red bad, --amber waiting, --surface panel, --accent.
const PANEL = 'var(--surface)'
const AMBER = 'var(--amber)'
export interface StatusLook {
  status: string
  stroke: string
  width: number
  fill: string
  dash: string
  badge: '' | '!' | '?'
  badgeFill: string
  ring: boolean
}
const makeLook = (stroke: string, width: number, fill: string, dash: string, badge: '' | '!' | '?', ring: boolean): StatusLook => ({
  status: '',
  stroke,
  width,
  fill,
  dash,
  badge,
  badgeFill: badge === '!' ? 'var(--red)' : AMBER,
  ring,
})
const LOOKS: Record<string, StatusLook> = {
  idle: makeLook('var(--line-2)', 1.5, PANEL, '', '', false),
  running: makeLook('var(--muted)', 1.5, PANEL, '', '', true),
  waiting: makeLook(AMBER, 4, PANEL, '', '?', false),
  waiting_on_you: makeLook(AMBER, 4, PANEL, '', '?', false),
  fault: makeLook('var(--red)', 4, PANEL, '', '!', false),
  filed: makeLook('var(--green)', 1.5, 'color-mix(in srgb, var(--green) 16%, var(--surface))', '', '', false),
  done_unchecked: makeLook(AMBER, 4, PANEL, '2 3', '', false),
  left_open: makeLook('var(--muted)', 1.5, PANEL, '6 4', '', false),
  not_made: makeLook('var(--line-2)', 1.5, 'none', '', '', false),
}
/** statusLook(status) -> the look of a node, with `status` the word it belongs to (idle for an unknown one). */
export function statusLook(status: string): StatusLook {
  const known = status in LOOKS
  const word = known ? status : 'idle'
  return { ...LOOKS[word], status: word }
}

/** nodeAppearance(status, mark) -> how a box is drawn: its status look, overridden by the change mark of the org chart (an added box is
 *  dashed in the accent colour, a moved one is ringed). Every renderer (the Three.js scenes and the 2D fallback) reads this one function. */
export function nodeAppearance(status: string, mark?: { mark?: string }): { look: StatusLook; stroke: string; strokeWidth: number; fill: string; dash: string } {
  const look = statusLook(status)
  if (mark?.mark === 'add') return { look, stroke: 'var(--accent)', strokeWidth: 1.8, fill: 'color-mix(in srgb, var(--accent) 12%, var(--surface))', dash: '5 3' }
  if (mark?.mark === 'move') return { look, stroke: 'var(--accent)', strokeWidth: 2.4, fill: look.fill, dash: '' }
  return { look, stroke: look.stroke, strokeWidth: look.width, fill: look.fill, dash: look.dash }
}

/* ---------------- the chip ---------------- */
function functionKey(n: Partial<TreeNode>): string {
  const id = text(n.id)
  const tail = id.slice(id.lastIndexOf('.') + 1)
  const found = [n.fn, clean(n.label).toLowerCase(), tail].find((k) => typeof k === 'string' && k in PERSONA)
  return found === undefined ? '' : (found as string)
}
function secondsText(s: unknown): string {
  const secs = finite(s as number) ? Math.max(0, s as number) : 0
  return secs < 10 ? String(round1(secs)) : group(secs)
}

export interface ChipText {
  line1: string
  line2: string
  tip: string
}
/** chipText(node) -> {line1, line2, tip}: what a box says. */
export function chipText(node: Partial<TreeNode>): ChipText {
  const n = isObj(node) ? node : {}
  const label = clean(n.label) || clean(n.id)
  if (n.kind === 'function') {
    const stats = isObj(n.meta) && isObj((n.meta as Record<string, unknown>).stats) ? ((n.meta as Record<string, unknown>).stats as Record<string, unknown>) : {}
    const key = functionKey(n)
    const failed = count(stats.atoms_failed)
    const tip = [unit(count(stats.calls), 'call', 'calls'), secondsText(stats.seconds) + ' s', unit(count(stats.tokens_in) + count(stats.tokens_out), 'token', 'tokens')]
    if (failed > 0) tip.push(failed + ' failed')
    return {
      line1: key === '' ? label : PERSONA[key],
      line2: count(stats.atoms_total) > 0 ? label + DOT + count(stats.atoms_open) + ' open' + DOT + count(stats.atoms_closed) + ' closed' : label,
      tip: tip.join(DOT),
    }
  }
  const detail = clean(n.detail)
  const line2 = n.kind === 'root' ? '' : n.kind === 'step' ? detail || clean(n.step_ref) : detail
  return { line1: label, line2, tip: [label, line2].filter(Boolean).join(DOT) }
}

/* ---------------- edge look ---------------- */
export type EdgeTone = 'org' | 'reads' | 'makes' | 'fix'
const EDGE_LOOKS: Record<string, { tone: EdgeTone; verb: string; dotted: boolean }> = {
  handoff: { tone: 'makes', verb: 'hands to', dotted: false },
  depends_on: { tone: 'reads', verb: 'reads', dotted: false },
  speaks_to: { tone: 'reads', verb: 'speaks to', dotted: true },
  step: { tone: 'reads', verb: 'leads to', dotted: false },
}
export const toneColor = (tone: EdgeTone): string =>
  tone === 'org' ? 'var(--line-2)' : tone === 'reads' ? 'var(--blue)' : tone === 'makes' ? 'var(--green)' : 'var(--accent)'
export function edgeLook(kind: string, label?: unknown): { kind: string; tone: EdgeTone; verb: string; dotted: boolean } {
  const known = kind in EDGE_LOOKS ? kind : 'step'
  const base = EDGE_LOOKS[known]
  const revises = known === 'depends_on' && text(label).trim().toLowerCase() === 'revises'
  return { kind: known, tone: revises ? 'fix' : base.tone, verb: revises ? 'revises' : base.verb, dotted: base.dotted }
}

/* ---------------- text width (no DOM to measure with) ---------------- */
const ASCII_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584,
  556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278,
  469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260,
  334, 584,
]
const MIDDLE_DOT = 0xb7
const ELLIPSIS_CODE = 0x2026
const WIDE_FROM = 0x2e80
function charWidth(code: number): number {
  if (code >= 32 && code <= 126) return ASCII_WIDTHS[code - 32]
  if (code === MIDDLE_DOT) return 333
  if (code === ELLIPSIS_CODE) return 1000
  return code >= WIDE_FROM ? 1000 : 556
}
export function textWidth(str: string, size: number): number {
  let units = 0
  for (const ch of text(str)) units += charWidth(ch.codePointAt(0) as number)
  return (units * (finite(size) ? size : 0)) / 1000
}
const TEXT_MARGIN = 4
/** fit(str, width, size) -> `str` when it fits, else its longest start plus an ellipsis. */
export function fit(str: string, width: number, size: number): string {
  const words = text(str)
  const room = finite(width) ? Math.max(0, width - 2 * TEXT_MARGIN) : 0
  if (textWidth(words, size) <= room) return words
  const dots = textWidth(ELLIPSIS, size)
  let used = 0
  let kept = ''
  for (const ch of words) {
    const nextW = used + textWidth(ch, size)
    if (nextW + dots > room) break
    used = nextW
    kept += ch
  }
  return kept.trimEnd() + ELLIPSIS
}

/* ---------------- summary ---------------- */
export interface Summary {
  line: string
  parts: string[]
  waiting: number
}
/** summary(graph) -> header pills, e.g. "2 teams · 10 function nodes · 1 waiting on you". */
export function summary(graph: Graph | { nodes: TreeNode[] }): Summary {
  const tree = forest(isObj(graph) && Array.isArray((graph as Graph).nodes) ? (graph as Graph).nodes : [])
  const byId = new Map(tree.nodes.map((n) => [n.id, n]))
  const total: Record<string, number> = { department: 0, division: 0, function: 0, step: 0 }
  const covered = new Map<string, boolean>()
  let waiting = 0
  tree.order.forEach((id) => {
    const n = byId.get(id)!
    const kind = n.kind in KIND_WORDS ? n.kind : 'step'
    if (kind in total) total[kind] += 1
    const asks = n.status === 'waiting_on_you'
    const above = covered.get(n.parent ?? '') === true
    if (asks && !above) waiting += 1
    covered.set(id, asks || above)
  })
  const parts: string[] = []
  if (total.department > 0) parts.push(unit(total.department, 'team', 'teams'))
  if (total.division > 0) parts.push(unit(total.division, 'division', 'divisions'))
  if (total.function > 0) parts.push(unit(total.function, 'function node', 'function nodes'))
  if (total.step > 0) parts.push(unit(total.step, 'step', 'steps'))
  if (waiting > 0) parts.push(waiting + ' waiting on you')
  return { line: parts.join(DOT), parts, waiting }
}

/* ---------------- the screen-reader sentence ---------------- */
function listOf(names: string[]): string {
  return names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
}
/** sentenceOf(prev, next): one sentence on what changed between two graphs, or ''. */
export function sentenceOf(prev: { nodes: TreeNode[] } | null, next: { nodes: TreeNode[] }): string {
  const d = diff(prev, next)
  const index = (g: { nodes?: TreeNode[] } | null): Map<string, TreeNode> =>
    new Map((isObj(g) && Array.isArray((g as { nodes: TreeNode[] }).nodes) ? (g as { nodes: TreeNode[] }).nodes : []).map((n) => [n.id, n]))
  const was = index(prev)
  const now = index(next)
  const name = (n: TreeNode): string => clean(n.label) || n.id
  const said = (change: { id: string }): string => {
    const n = now.get(change.id)!
    const word = statusWord(n.status, n.kind, isObj(n.meta) ? (n.meta as Record<string, unknown>).wait_on : undefined) || 'idle'
    return name(n) + ' is ' + word
  }
  const statusSentence = (list: Array<{ id: string }>): string => said(list[0]) + (list.length > 1 ? ' (and ' + (list.length - 1) + ' more)' : '')
  const needing = d.status.filter((c) => c.to === 'waiting_on_you' || c.to === 'fault')
  if (needing.length) return statusSentence(needing)
  if (d.added.length) {
    const names = d.added.map((id) => name(now.get(id)!))
    if (names.length > 3) return names.length + ' nodes were added'
    if (names.length > 1) return listOf(names) + ' were added'
    const parent = now.get(d.added[0])!.parent
    return names[0] + ' was added' + (parent && now.has(parent) ? ' under ' + name(now.get(parent)!) : '')
  }
  if (d.status.length) return statusSentence(d.status)
  if (d.removed.length) {
    const names = d.removed.map((id) => name(was.get(id)!))
    return names.length > 3 ? names.length + ' nodes were removed' : names.length > 1 ? listOf(names) + ' were removed' : names[0] + ' was removed'
  }
  return ''
}

export const LABEL_SIZE = 13
export const SUB_SIZE = 11
export { functionKey }
