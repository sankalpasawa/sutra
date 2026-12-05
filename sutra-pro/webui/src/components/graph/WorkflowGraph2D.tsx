/** WorkflowGraph2D — the ONE 2D renderer of the Agent Org graphs: the SVG tree with box semantics, kept only as the fallback of the
 *  Three.js scenes (no WebGL, or `prefers-reduced-motion`; see WorkflowGraphPane) and, with `GraphList`, the home of the List view
 *  (a collapsed tree). It draws the layout the pane hands it with graphRender's look and has the stage behaviour: pan + zoom + Fit,
 *  bring the selected node into view, unseen-message dots. The pane around it (summary, live chip, banner, screen-reader sentence)
 *  is WorkflowGraphPane. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactElement, WheelEvent as ReactWheelEvent } from 'react'
import {
  chipText,
  fit,
  functionKey,
  kindWord,
  LABEL_SIZE,
  nodeAppearance,
  PERSONA,
  statusLook,
  statusWord,
  SUB_SIZE,
  toneColor,
  edgeLook,
} from '../../three/graphRender'
import { forest, type Graph, type LaidEdge, type LaidNode, type Layout, type TreeNode } from '../../three/graphLayout'
import { Fold } from '../ui/Fold'
import { Icon } from '../ui/Icon'
import { ancestorsOf, useDisclosureSet, useTreeNav } from '../../hooks/useDisclosure'
import type { NodeMark } from '../../api/graph'
import type { GraphStageProps } from './graphModel'

const MIN_SCALE = 0.25
const MAX_SCALE = 4
const CLICK_DISTANCE = 4
const REVEAL_MARGIN = 24

interface Transform {
  k: number
  x: number
  y: number
}
const clampScale = (k: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, k))
function zoomAbout(t: Transform, factor: number, px: number, py: number): Transform {
  const k = clampScale(t.k * factor)
  const ratio = k / t.k
  return { k, x: px - (px - t.x) * ratio, y: py - (py - t.y) * ratio }
}
const homeOf = (drawingWidth: number, viewportWidth: number): Transform => ({ k: 1, x: (viewportWidth - drawingWidth) / 2, y: 0 })
function bringIntoView(t: Transform, box: { x: number; y: number; w: number; h: number }, size: { w: number; h: number }, margin: number): Transform {
  const axis = (pos: number, extent: number, view: number, shift: number): number => {
    const lo = pos * t.k + shift
    const hi = (pos + extent) * t.k + shift
    if (lo < margin) return shift + (margin - lo)
    if (hi > view - margin) return shift - (hi - (view - margin))
    return shift
  }
  return { k: t.k, x: axis(box.x, box.w, size.w, t.x), y: axis(box.y, box.h, size.h, t.y) }
}

const round = (n: number): number => Math.round(n * 100) / 100

/** The SVG stage: the layout as boxes and links, with pan, zoom and Fit. */
export function WorkflowGraph2D({ layout, mode, selectedId, onActivate, marks, ring, unread, fresh, dim, fitTick, title }: GraphStageProps): ReactElement {
  const stageRef = useRef<HTMLDivElement>(null)
  const [t, setT] = useState<Transform>({ k: 1, x: 0, y: 0 })
  const touched = useRef(false)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [hotId, setHotId] = useState('')

  // measure the stage so Home can centre the drawing
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = (): void => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const goHome = (): void => {
    touched.current = false
    setT(homeOf(layout.width, stageRef.current?.clientWidth ?? size.w))
  }
  // Home whenever the drawing or the viewport changes and the owner has not panned.
  useEffect(() => {
    if (!touched.current) setT(homeOf(layout.width, stageRef.current?.clientWidth ?? size.w))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout.width, size.w])
  // The pane's Fit button.
  const lastFit = useRef(fitTick)
  useEffect(() => {
    if (lastFit.current === fitTick) return
    lastFit.current = fitTick
    goHome()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitTick])

  // bring the selected node into view (keyboard or a Show-in-graph from elsewhere)
  useEffect(() => {
    if (!selectedId) return
    const n = layout.nodes.find((x) => x.id === selectedId)
    const el = stageRef.current
    if (!n || !el || !el.clientWidth) return
    const next = bringIntoView(t, n, { w: el.clientWidth, h: el.clientHeight }, REVEAL_MARGIN)
    if (next.x !== t.x || next.y !== t.y) {
      touched.current = true
      setT(next)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, layout])

  // ---- pan + zoom (pointer events; a move of 4px or less still clicks)
  const drag = useRef<{ id: number; sx: number; sy: number; tx: number; ty: number; active: boolean } | null>(null)
  const skipClick = useRef(false)
  const stagePoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const r = stageRef.current?.getBoundingClientRect()
    return { x: clientX - (r?.left ?? 0), y: clientY - (r?.top ?? 0) }
  }
  const onPointerDown = (e: ReactPointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, tx: t.x, ty: t.y, active: false }
  }
  const onPointerMove = (e: ReactPointerEvent): void => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.sx
    const dy = e.clientY - d.sy
    if (!d.active) {
      if (Math.hypot(dx, dy) <= CLICK_DISTANCE) return
      d.active = true
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      } catch {
        /* a pointer that is already gone */
      }
    }
    touched.current = true
    setT({ k: t.k, x: d.tx + dx, y: d.ty + dy })
  }
  const endDrag = (): void => {
    if (drag.current?.active) {
      skipClick.current = true
      setTimeout(() => (skipClick.current = false), 0)
    }
    drag.current = null
  }
  const onWheel = (e: ReactWheelEvent): void => {
    const scale = e.deltaMode === 1 ? 0.05 : e.deltaMode ? 1 : 0.002
    const at = stagePoint(e.clientX, e.clientY)
    touched.current = true
    setT((prev) => zoomAbout(prev, Math.pow(2, -e.deltaY * scale * (e.ctrlKey ? 10 : 1)), at.x, at.y))
  }

  const activate = (id: string): void => {
    if (skipClick.current) return
    onActivate(id)
  }

  const near = useMemo(() => {
    const s = new Set<string>()
    if (hotId) {
      layout.links.concat(layout.edges as unknown as typeof layout.links).forEach((e) => {
        if (e.from === hotId) s.add(e.to)
        if (e.to === hotId) s.add(e.from)
      })
    }
    return s
  }, [hotId, layout])

  return (
    <div
      className={`wgstage${drag.current?.active ? ' panning' : ''}`}
      ref={stageRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onWheel={onWheel}
    >
      <svg className="wgsvg" width={size.w || 1} height={size.h || 1} role="group" aria-label={title}>
        <defs>
          {(['org', 'reads', 'makes', 'fix'] as const).map((tone) => (
            <marker key={tone} id={`wg-arrow-${tone}`} viewBox="0 0 8 8" refX="7.2" refY="4" markerWidth="6" markerHeight="6" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M1.4 1.4 L7.2 4 L1.4 6.6 Q2.4 4 1.4 1.4 Z" fill={toneColor(tone)} stroke={toneColor(tone)} />
            </marker>
          ))}
        </defs>
        <g transform={`translate(${round(t.x)} ${round(t.y)}) scale(${round(t.k)})`}>
          <g className="wgedges">
            {layout.links.map((e) => (
              <TreeLinkPath key={`t:${e.from}>${e.to}`} e={e} hot={hotId} />
            ))}
            {layout.edges.map((e) => (
              <CrossLinkPath key={e.id} e={e} hot={hotId} />
            ))}
          </g>
          <g className="wgnodes">
            {layout.nodes.map((n) => (
              <NodeBox
                key={n.id}
                n={n}
                selected={n.id === selectedId}
                hot={hotId}
                near={near}
                fresh={fresh.has(n.id)}
                mark={marks?.[n.id]}
                ring={ring === n.id}
                unread={unread?.has(n.id) ?? false}
                onActivate={activate}
                onHover={setHotId}
                action={mode === 'chart' ? 'Show details.' : undefined}
                dimOpacity={dim ? (dim.hits.has(n.id) ? 1 : dim.ancestors.has(n.id) ? 0.7 : 0.22) : 1}
              />
            ))}
          </g>
        </g>
      </svg>
      {layout.nodes.length === 0 && <p className="wgempty">Nothing to draw yet.</p>}
    </div>
  )
}

/* ---------------- one tree link ---------------- */
function TreeLinkPath({ e, hot }: { e: Layout['links'][number]; hot: string }): ReactElement {
  const cls = `wgedge e-org${hot ? (e.from === hot || e.to === hot ? ' hot' : ' dim') : ''}`
  return <path className={cls} data-from={e.from} data-to={e.to} d={e.d} fill="none" stroke={toneColor('org')} markerEnd="url(#wg-arrow-org)" />
}
function CrossLinkPath({ e, hot }: { e: LaidEdge; hot: string }): ReactElement {
  const look = edgeLook(e.kind, e.label)
  const cls = `wgedge e-${look.kind}${e.loop ? ' loop' : ''}${hot ? (e.from === hot || e.to === hot ? ' hot' : ' dim') : ''}`
  const style = look.dotted && !e.loop ? { strokeDasharray: '1.5 4' } : undefined
  return <path className={cls} data-from={e.from} data-to={e.to} d={e.d} fill="none" stroke={toneColor(look.tone)} markerEnd={`url(#wg-arrow-${look.tone})`} style={style} />
}

/* ---------------- one node box (box semantics) ---------------- */
function NodeBox({
  n,
  selected,
  hot,
  near,
  fresh,
  mark,
  ring,
  unread,
  onActivate,
  onHover,
  action,
  dimOpacity,
}: {
  n: LaidNode
  selected: boolean
  hot: string
  near: Set<string>
  fresh: boolean
  mark?: NodeMark
  ring: boolean
  unread: boolean
  onActivate: (id: string) => void
  onHover: (id: string) => void
  action?: string
  dimOpacity: number
}): ReactElement {
  const { look, stroke, strokeWidth, fill, dash } = nodeAppearance(n.status, mark)
  const chip = chipText(n)
  const cx = n.x + n.w / 2
  const cy = n.y + n.h / 2
  const two = chip.line2 !== ''
  const shown1 = fit(chip.line1, n.w, LABEL_SIZE)
  const shown2 = fit(chip.line2, n.w, SUB_SIZE)

  const classes = ['wgnode', `k-${n.kind}`, `st-${look.status}`]
  if (selected) classes.push('sel')
  if (hot) classes.push(n.id === hot ? 'hot' : near.has(n.id) ? 'near' : 'dim')
  if (fresh) classes.push('wnew')
  if (ring) classes.push('cur')
  if (mark) classes.push(`mk-${mark.mark}`)

  const key = n.kind === 'function' ? functionKey(n) : ''
  const name = (n.label || n.id).trim()
  const role = n.kind === 'root' ? '' : key === '' ? kindWord(n.kind) : PERSONA[key]
  const spoken = [name, role.toLowerCase() === name.toLowerCase() ? '' : role, statusWord(look.status, n.kind, (n.meta as Record<string, unknown>)?.wait_on)]
    .filter(Boolean)
    .join(', ')
  const aria = `${spoken}.${mark && mark.tag ? ' ' + mark.tag + '.' : ''} ${action ?? (n.kind === 'root' ? 'Go to the org chat.' : 'Open chat.')}`
  const full = [chip.line1, chip.line2].filter(Boolean).join(' · ')
  const cut = shown1 !== chip.line1 || shown2 !== chip.line2
  const tooltip = [chip.tip, cut && chip.tip !== full ? full : '', mark ? mark.tag : ''].filter(Boolean).join('\n')

  return (
    <g
      className={classes.join(' ')}
      data-id={n.id}
      tabIndex={0}
      role="button"
      aria-label={aria}
      aria-current={selected ? 'true' : undefined}
      style={dimOpacity < 1 ? { opacity: dimOpacity } : undefined}
      onClick={() => onActivate(n.id)}
      onMouseEnter={() => onHover(n.id)}
      onMouseLeave={() => onHover('')}
      onFocus={() => onHover(n.id)}
      onBlur={() => onHover('')}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onActivate(n.id)
        }
      }}
    >
      <title>{tooltip}</title>
      {ring && <rect className="wgcur" x={n.x - 6} y={n.y - 6} width={n.w + 12} height={n.h + 12} rx={14} fill="none" stroke="var(--accent)" strokeWidth={2} />}
      {look.ring && <rect className="wgring" x={n.x - 4} y={n.y - 4} width={n.w + 8} height={n.h + 8} rx={12} fill="none" stroke={stroke} strokeWidth={strokeWidth} />}
      <rect className="wgshape" x={n.x} y={n.y} width={n.w} height={n.h} rx={8} fill={fill} stroke={stroke} strokeWidth={strokeWidth} strokeDasharray={dash || undefined} />
      {n.kind === 'division' && [-16, -8, 0, 8, 16].map((dx) => <circle key={dx} className="wgdot" cx={cx + dx} cy={n.y + 5} r={2} fill="var(--muted)" />)}
      <text className="wglab" x={cx} y={two ? cy - 3 : cy + 4.5} textAnchor="middle" fontSize={LABEL_SIZE} fill="var(--ink)">
        {shown1}
      </text>
      {two && (
        <text className="wgsub" x={cx} y={cy + 13} textAnchor="middle" fontSize={SUB_SIZE} fill="var(--muted)">
          {shown2}
        </text>
      )}
      {mark && (mark.mark === 'add' || mark.mark === 'move') && (
        <text className="wgtag" x={n.x + 2} y={n.y - 5} fontSize={10} fill="var(--accent)">
          {mark.mark === 'add' ? 'added' : 'moved'}
        </text>
      )}
      {look.badge && (
        <>
          <circle className="wgbadge" cx={n.x + n.w - 2} cy={n.y + 2} r={8} fill={look.badgeFill} />
          <text x={n.x + n.w - 2} y={n.y + 6} textAnchor="middle" fontSize={12} fontWeight={700} fill="var(--accent-fg)">
            {look.badge}
          </text>
        </>
      )}
      {unread && <circle className="wgunread" cx={n.x + 8} cy={n.y + 8} r={4} fill="var(--accent)" />}
    </g>
  )
}

/* ---------------- the List view: the same tree as a COLLAPSED outline ---------------- */

interface ListCtx {
  nodes: Map<string, TreeNode>
  children: Map<string, string[]>
  selectedId: string | null
  unread?: Set<string>
  fresh: Set<string>
  isOpen: (id: string) => boolean
  toggle: (id: string) => void
  onActivate: (id: string) => void
}

const indent = (level: number): CSSProperties => ({ '--lvl': level }) as CSSProperties

/** One row's columns: the chevron (or its blank), the name, what the node does, its state, the unseen dot. The name never wraps and
 *  never shrinks (it is its own column); the description is the column that gives way and ends in an ellipsis. */
function RowCells({ node, branch, open, ctx }: { node: TreeNode; branch: boolean; open: boolean; ctx: ListCtx }): ReactElement {
  const look = statusLook(node.status)
  const chip = chipText(node)
  const word = statusWord(look.status, node.kind, (node.meta as Record<string, unknown>)?.wait_on)
  return (
    <>
      <span className="wgochev" data-open={open ? 'true' : 'false'} aria-hidden="true">
        {branch && <Icon name="chevron" size={14} />}
      </span>
      <span className="wgolab" title={chip.line1}>
        {chip.line1}
      </span>
      <span className="wgosub" title={chip.line2 || undefined}>
        {chip.line2}
      </span>
      <span className="wgost">{word}</span>
      <span className="wgodot">{ctx.unread?.has(node.id) && <span className="wgounread" title="Unseen messages" />}</span>
    </>
  )
}

function ListRow({ id, level, ctx }: { id: string; level: number; ctx: ListCtx }): ReactElement | null {
  const node = ctx.nodes.get(id)
  if (!node) return null
  const kids = ctx.children.get(id) ?? []
  const branch = kids.length > 0
  const open = branch && ctx.isOpen(id)
  const selected = id === ctx.selectedId
  const look = statusLook(node.status)
  const cls = `wgobtn${selected ? ' sel' : ''}`
  const itemCls = `wgoitem k-${node.kind} st-${look.status}${ctx.fresh.has(id) ? ' wnew' : ''}`
  if (!branch) {
    return (
      <div className={itemCls}>
        <button type="button" role="treeitem" aria-level={level} className={cls} data-id={id} aria-current={selected ? 'true' : undefined} style={indent(level)} onClick={() => ctx.onActivate(id)}>
          <RowCells node={node} branch={false} open={false} ctx={ctx} />
        </button>
      </div>
    )
  }
  const name = (node.label || node.id).trim()
  return (
    <div className={itemCls}>
      <div className="wgobranch">
        {/* A branch row opens and closes (a click, and ArrowRight / ArrowLeft); the node itself opens from the button beside it. */}
        <button
          type="button"
          role="treeitem"
          aria-level={level}
          aria-expanded={open}
          className={cls}
          data-id={id}
          aria-current={selected ? 'true' : undefined}
          style={indent(level)}
          onClick={() => ctx.toggle(id)}
        >
          <RowCells node={node} branch open={open} ctx={ctx} />
        </button>
        <button type="button" className="wgoopen linkbtn" aria-label={`Open ${name}`} onClick={() => ctx.onActivate(id)}>
          Open
        </button>
      </div>
      <Fold open={open}>
        <div role="group" aria-label={name}>
          {kids.map((k) => (
            <ListRow key={k} id={k} level={level + 1} ctx={ctx} />
          ))}
        </div>
      </Fold>
    </div>
  )
}

/** The outline of the graph's tree. Every parent starts CLOSED (only the roots show); a `selectedId` opens exactly the nodes above
 *  it, once; the person's own opens and closes are never undone. Arrow keys, Home and End walk it (useTreeNav). */
export function GraphList({
  graph,
  selectedId,
  unread,
  fresh,
  onActivate,
}: {
  graph: Graph | null
  selectedId: string | null
  unread?: Set<string>
  fresh: Set<string>
  onActivate: (id: string) => void
}): ReactElement {
  const treeRef = useRef<HTMLDivElement>(null)
  useTreeNav(treeRef)
  const set = useDisclosureSet()
  const model = useMemo(() => {
    if (!graph) return null
    const tree = forest(graph.nodes)
    const parentOf = new Map<string, string | null>(tree.nodes.map((n) => [n.id, n.parent]))
    return { tree, nodes: new Map(tree.nodes.map((n) => [n.id, n])), parentOf }
  }, [graph])

  // A selection opens the nodes above it ONCE. The poll and the SSE events hand over a new graph object every few seconds
  // (so `model` changes with identical data): a branch the owner closed afterwards must stay closed. The selection that
  // was revealed is remembered here, outside the refetch; a node that has not arrived yet is revealed when it does.
  const { reveal } = set
  const revealed = useRef<string | null>(null)
  useEffect(() => {
    if (!selectedId) {
      revealed.current = null
      return
    }
    if (!model || !model.parentOf.has(selectedId) || revealed.current === selectedId) return
    revealed.current = selectedId
    reveal(ancestorsOf(model.parentOf, selectedId))
  }, [model, selectedId, reveal])

  if (!model || model.tree.roots.length === 0) return <p className="wgempty">Nothing here yet.</p>
  const ctx: ListCtx = { nodes: model.nodes, children: model.tree.children, selectedId, unread, fresh, isOpen: set.isOpen, toggle: set.toggle, onActivate }
  return (
    <div className="wgtree" role="tree" aria-label="Org" ref={treeRef}>
      {model.tree.roots.map((id) => (
        <ListRow key={id} id={id} level={1} ctx={ctx} />
      ))}
    </div>
  )
}
