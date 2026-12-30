import type { Line, Link, OpenFiles } from '../../../three/nest/picture'
import type { Frame } from './frame'
import { flowsIn, tagOf } from './nest'
import type { NestNode, Through } from './nest'
import { fileName, filesIn, filesSaid, readersOf, willMake } from './words'

/** The files of one circle, laid open: what it was made from at the left, its own files on its edge, who reads them at the right. Pure: from
 *  the record and the room to rows of words for the page and lines for the canvas. */

/** One end of a line outside the circle. */
interface Item {
  key: string
  node: NestNode
  /** The files the record names for it; none when it only says that the one read the other. */
  paths: string[]
  /** The workflows inside that it is tied to. */
  ends: string[]
}
export type Lit = '' | 'on' | 'off'
export interface Row {
  key: string
  y: number
  kind: 'file' | 'flow' | 'more' | 'charter'
  name: string
  tag: string
  sub: string
  /** Where a press leads; null when it leads nowhere. */
  node: NestNode | null
  /** The file to look at there. */
  path: string
  lit: Lit
}
export interface OwnRow {
  key: string
  y: number
  /** How far it stands from the middle of the circle to its edge. */
  edge: number
  /** '' for the ones that have no room. */
  path: string
  name: string
  /** It is not made yet: there is nothing to open. */
  will: boolean
  lit: Lit
}
export interface Laid {
  left: Row[]
  right: Row[]
  own: OwnRow[]
  open: OpenFiles
  /** The upper edge of the words in the circle. */
  title: number
}
export interface Asked {
  node: NestNode
  through: Through
  /** How high a circle stands in the picture, so that lines leave in the order of what they come from. */
  yOf: (id: string) => number
  charter: string
  far: boolean
  /** The row that is pointed at, and the file that was pressed. */
  hot: string
  picked: string
  /** Where the files are laid open. */
  at: Frame['files']
}

/** Rows on a side, files of its own, diamonds on the edge of a large circle. */
export const MOST = 6
export const OWN = 4
const PORTS = 8

const inside = (n: NestNode, outer: NestNode): boolean => n === outer || (n.parent !== null && inside(n.parent, outer))
/** The largest circle around `n` that does not hold `me`. */
const outermost = (n: NestNode, me: NestNode): NestNode => (n.parent && !inside(me, n.parent) ? outermost(n.parent, me) : n)

interface Group {
  key: string
  items: Item[]
  node: NestNode | null
}
const alone = (i: Item): Group => ({ key: i.key, items: [i], node: i.node })
/** Never more than six on a side: more are put together by the circle they lie in, and what is left over becomes "and 9 more". */
export function fold(items: Item[], me: NestNode): Group[] {
  if (items.length <= MOST) return items.map(alone)
  const by = new Map<NestNode, Item[]>()
  for (const i of items) by.set(outermost(i.node, me), [...(by.get(outermost(i.node, me)) ?? []), i])
  const groups: Group[] = [...by].map(([node, of]) => (of.length === 1 ? { key: of[0]!.key, items: of, node: of[0]!.node } : { key: `${of[0]!.key[0]} ${node.id}`, items: of, node }))
  if (groups.length <= MOST) return groups
  const rest = groups.slice(MOST - 1)
  return [...groups.slice(0, MOST - 1), { key: `${rest[0]!.key[0]} more`, items: rest.flatMap((g) => g.items), node: null }]
}

const NOT_SAID = 'which file is not recorded'
const waits = (n: NestNode): boolean => n.state === 'next'
const has = (list: readonly string[], x: string): boolean => list.includes(x)

/** Everything that comes in and goes out, one item for each file or workflow at the other end. */
export function itemsOf(node: NestNode, t: Through, yOf: Asked['yOf'] = () => 0): { ins: Item[]; outs: Item[] } {
  const mine = flowsIn(node), own = filesIn(node), one = node.kids.length === 0
  const ins = t.from.map(({ path, by }): Item => ({
    key: `l ${by.id} ${path}`,
    node: by,
    paths: path ? [path] : [],
    ends: mine.filter((n) => (path ? has(n.flow?.given ?? [], path) : has(n.flow?.reads ?? [], by.id))).map((n) => n.id),
  }))
  const outs = readersOf(t).map(({ node: reader, files }): Item => ({
    key: `q ${reader.id}`,
    node: reader,
    paths: [...new Set(files)],
    ends: mine.filter((n) => (files.length ? (n.flow?.files ?? []).some((f) => has(files, f.path)) : has(reader.flow?.reads ?? [], n.id))).map((n) => n.id),
  }))
  const mean = (list: number[]): number => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : Infinity)
  const height = (i: Item): number => mean(one ? i.paths.map((p) => own.indexOf(p)) : i.ends.map(yOf))
  const sorted = (list: Item[]): Item[] => list.map((i, k) => ({ i, k, h: height(i) })).sort((a, b) => (a.h === b.h ? a.k - b.k : a.h - b.h)).map((x) => x.i)
  return { ins: one ? ins : sorted(ins), outs: sorted(outs) }
}

export function layOpen(a: Asked): Laid {
  const { node, at, hot, far } = a, one = node.kids.length === 0, y0 = at.y, rim = one ? at.r : at.big
  const { ins, outs } = itemsOf(node, a.through, a.yOf)
  // the card beside the whole picture has room for all of them
  const groups = (list: Item[]): Group[] => (far ? list.map(alone) : fold(list, node))
  const L = groups(ins), R = groups(outs), will = one && filesIn(node).length === 0, files = will ? willMake(node) : filesIn(node)
  const spread = (i: number, n: number): number => y0 + (i - (n - 1) / 2) * at.row
  const edgeAt = (y: number): number => Math.sqrt(Math.max(0, rim * rim - (y - y0) ** 2))

  /* its own files, on the edge of a circle that is one workflow */
  const shown = !one ? [] : files.length <= OWN ? files : files.slice(0, OWN - 1)
  const rows = shown.length + (one && files.length > OWN ? 1 : 0), head = 52 + rows * 30
  const fileY = (j: number): number => y0 - head / 2 + 67 + j * 30
  const portOf = (path: string): number => (has(shown, path) ? shown.indexOf(path) : shown.length)
  const looked = hot.startsWith('f ') ? hot.slice(2) : a.picked
  const reads = R.find((g) => g.key === hot)?.items.flatMap((i) => i.paths)
  const own = Array.from({ length: rows }, (_, j): OwnRow => {
    const path = shown[j] ?? '', key = `f ${path}`, held = path ? [path] : files.slice(shown.length)
    const lit: Lit = hot === key || (path !== '' && files.length > 1 && a.picked === path) ? 'on' : reads ? (held.some((p) => has(reads, p)) ? '' : 'off') : looked && !has(held, looked) ? 'off' : ''
    return { key, y: fileY(j), edge: edgeAt(fileY(j)), path, name: path ? fileName(path) : `and ${files.length - shown.length} more`, will, lit }
  })

  /* the files that leave a large circle, on its edge in the order of what they come from */
  const heights = new Map(flowsIn(node).flatMap((n) => (n.flow?.files ?? []).map((f) => [f.path, a.yOf(n.id)] as const)))
  const leaving = one ? [] : [...new Set(outs.flatMap((i) => i.paths))].sort((p, q) => (heights.get(p) ?? 0) - (heights.get(q) ?? 0))
  const perRow = leaving.length > PORTS
  const open = new Set(flowsIn(node).filter((n) => n.state !== 'done' && n.state !== 'off').flatMap((n) => (n.flow?.files ?? []).map((f) => f.path)))
  const ports = perRow ? R.map((g) => g.key) : leaving
  const portY = (j: number): number => y0 + (j - (ports.length - 1) / 2) * 18

  const lines: Line[] = [], diamonds: Array<{ x: number; y: number; made: boolean }> = [], glow = new Set<string>()
  const link = (x0: number, yy0: number, x1: number, yy1: number, on: boolean, dash: boolean): void => void lines.push({ x0, y0: yy0, x1, y1: yy1, on, dash })
  const sideLit = (g: Group, able = true): Lit => (hot === g.key ? 'on' : !able || (hot !== '' && hot[0] === g.key[0]) ? 'off' : '')
  const more = (g: Group, y: number): Row => ({ key: g.key, y, kind: 'more', name: `and ${g.items.length} more`, tag: '', sub: 'on the whole map', node: null, path: '', lit: sideLit(g) })

  const left = L.map((g, i): Row => {
    const y = spread(i, L.length), first = g.items[0]!, path = first.paths[0] ?? '', lit = sideLit(g)
    link(at.from + 9, y, at.x - rim - 3, y0, lit !== 'off', waits(node))
    if (g.items.some((x) => x.paths.length)) diamonds.push({ x: at.from, y, made: g.items.every((x) => x.node.state === 'done' || x.node.state === 'off') })
    if (hot === g.key && !one) g.items.forEach((x) => x.ends.forEach((id) => glow.add(id)))
    if (!g.node) return more(g, y)
    const many = g.items.length > 1, n = g.node, row = { key: g.key, y, node: n, path: many ? '' : path, lit }
    if (many) return { ...row, kind: 'file', name: `${g.items.length} files`, tag: n.tag, sub: n.name }
    return path ? { ...row, kind: 'file', name: fileName(path), tag: n.tag, sub: n.name } : { ...row, kind: 'flow', name: n.name, tag: n.tag, sub: NOT_SAID }
  })
  if (left.length === 0 && a.charter) {
    left.push({ key: 'l charter', y: y0, kind: 'charter', name: 'The Charter', tag: '', sub: 'the plan every workflow reads', node: null, path: a.charter, lit: '' })
    link(at.from + 9, y0, at.x - rim - 3, y0, true, waits(node))
    diamonds.push({ x: at.from, y: y0, made: true })
  }
  for (const o of own) diamonds.push({ x: at.x + o.edge, y: o.y, made: !will && (node.state === 'done' || node.state === 'off') })
  if (!one) ports.forEach((p, j) => diamonds.push({ x: at.x + edgeAt(portY(j)), y: portY(j), made: !(perRow ? (R[j]?.items.flatMap((i) => i.paths) ?? []) : [p]).some((f) => open.has(f)) }))

  const right = R.map((g, i): Row => {
    const y = spread(i, R.length), paths = [...new Set(g.items.flatMap((x) => x.paths))]
    const lit = sideLit(g, !one || looked === '' || has(paths, looked)), dash = g.items.every((x) => waits(x.node)), x1 = at.to - 13
    const from = (yy: number, gap: number): [number, number] => [at.x + edgeAt(yy) + gap, yy]
    if (one) for (const j of new Set(paths.map(portOf))) link(...from(fileY(j), 9), x1, y, lit !== 'off' && (looked === '' || portOf(looked) === j), dash)
    else ports.forEach((p, j) => (perRow ? p === g.key : has(paths, p)) && link(...from(portY(j), 9), x1, y, lit !== 'off', dash))
    // the record says that it read this circle, and not which file: its line begins at the edge, at no diamond
    if (paths.length === 0 && !(perRow && !one)) link(...from(nearest(one ? (rows ? fileY(rows) : y0) : ports.length ? portY(ports.length) : y0, y0, rim), 3), x1, y, lit !== 'off', dash)
    if (hot === g.key && !one) g.items.forEach((x) => x.ends.forEach((id) => glow.add(id)))
    if (!g.node) return more(g, y)
    const n = g.node, many = g.items.length > 1, reading = waits(n) ? 'will read' : 'reads', made = n.flow?.files ?? []
    const sub = many
      ? `${g.items.length} workflows in it`
      : paths.length === 0
        ? `${reading} ${one ? node.tag : g.items[0]!.ends.slice(0, 2).map(tagOf).join(' and ')}, ${NOT_SAID}`
        : !one
          ? `${reading} ${paths.length > 1 ? `${paths.length} files` : fileName(paths[0]!)}`
          : made.length
            ? `${n.state === 'live' ? 'is making' : 'made'} ${filesSaid(made.map((f) => f.path))}`
            : willMake(n).length
              ? `will make ${filesSaid(willMake(n))}`
              : waits(n)
                ? 'has not started'
                : 'has made no file yet'
    return { key: g.key, y, kind: 'flow', name: n.name, tag: n.tag, sub, node: n, path: '', lit }
  })

  const lit = (key: string): boolean => hot === '' || hot === key
  const links: Link[] = far
    ? [...ins.map((i) => ({ from: i.node.id, to: node.id, on: lit(i.key) })), ...outs.map((i) => ({ from: node.id, to: i.node.id, on: lit(i.key) }))]
    : []
  return { left, right, own, title: y0 - head / 2, open: { id: node.id, far, spot: { x: at.x, y: y0, r: rim }, lines: far ? [] : lines, diamonds: far ? [] : diamonds, links, glow } }
}

/** A height at which the edge of a circle still faces the reader. */
const nearest = (y: number, y0: number, r: number): number => Math.max(y0 - r * 0.8, Math.min(y0 + r * 0.8, y))
