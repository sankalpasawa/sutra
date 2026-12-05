/** WorkflowGraph — the SVG tree view with box semantics (the migration of the old graph_view.js +
 *  graph_render.js SVG half into React). It lays out a GraphViewWire with graphLayout, draws the
 *  boxes/links/badges with graphRender's look, and adds the pane behaviour: pan + zoom + Fit, bring
 *  the selected node into view, a Graph/List toggle, a live chip, a new-node flash, unseen-message
 *  dots, a screen-reader change sentence and a keep-the-last-good-picture banner. The org chart uses
 *  the same component (marks + ring props). Fetching, toggles that refetch (Overview/Detail,
 *  This-team/All-teams) and the live/poll state live in the screen; this component is the picture. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactElement, WheelEvent as ReactWheelEvent } from 'react'
import {
  chipText,
  fit,
  functionKey,
  kindWord,
  LABEL_SIZE,
  PERSONA,
  sentenceOf,
  statusLook,
  statusWord,
  SUB_SIZE,
  toneColor,
  edgeLook,
  summary as summaryOf,
} from './graphRender'
import { diff, forest, layout as layoutGraph, validate, type Graph, type LaidEdge, type LaidNode, type Layout, type TreeNode } from './graphLayout'
import type { GraphViewWire } from './graphLayout'
import type { NodeMark } from '../api/graph'

const MIN_SCALE = 0.25
const MAX_SCALE = 4
const CLICK_DISTANCE = 4
const FRESH_MS = 1200
const REVEAL_MARGIN = 24

export type LiveState = 'live' | 'polling' | 'offline'
export type ViewMode = 'graph' | 'list'

export interface WorkflowGraphProps {
  /** The engine input to draw (the /api/graph answer, or chartToWire of a ChartView). */
  wire: GraphViewWire
  mode?: 'graph' | 'chart'
  view: ViewMode
  selectedId: string | null
  onSelect: (id: string) => void
  /** A click / Enter / Space on a node (open its chat or card). */
  onOpen?: (id: string) => void
  /** Org chart only: the nodes the selected change touched, and the team being viewed. */
  marks?: Record<string, NodeMark>
  ring?: string | null
  /** Node ids with an unseen message (a dot). */
  unread?: Set<string>
  live?: LiveState
  /** A fetch error from the screen: the banner shows, the last good picture stays. */
  error?: string | null
  onRetry?: () => void
  title?: string
  /** Find highlight: when set, the matched nodes stay lit, their ancestors dim, the rest fade. */
  dim?: { hits: Set<string>; ancestors: Set<string> } | null
}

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

const reducedMotion = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** validate + layout, keeping the last good picture when the data is not a graph (X5). */
function useLayout(wire: GraphViewWire): { layout: Layout | null; graph: Graph | null; badData: boolean } {
  const last = useRef<{ layout: Layout; graph: Graph } | null>(null)
  return useMemo(() => {
    try {
      const { graph } = validate(wire)
      const laid = layoutGraph(graph)
      last.current = { layout: laid, graph }
      return { layout: laid, graph, badData: false }
    } catch {
      return { layout: last.current?.layout ?? null, graph: last.current?.graph ?? null, badData: true }
    }
  }, [wire])
}

export function WorkflowGraph(props: WorkflowGraphProps): ReactElement {
  const { wire, mode = 'graph', view, selectedId, onSelect, onOpen, marks, ring, unread, live = 'offline', error, onRetry, dim } = props
  const { layout, graph, badData } = useLayout(wire)
  const stageRef = useRef<HTMLDivElement>(null)
  const [t, setT] = useState<Transform>({ k: 1, x: 0, y: 0 })
  const touched = useRef(false)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [hotId, setHotId] = useState('')
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [srSentence, setSrSentence] = useState('')
  const prevGraph = useRef<Graph | null>(null)
  const freshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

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
    setT(homeOf(layout ? layout.width : 0, stageRef.current?.clientWidth ?? size.w))
  }
  // Home whenever the drawing or the viewport changes and the owner has not panned.
  useEffect(() => {
    if (!touched.current) setT(homeOf(layout ? layout.width : 0, stageRef.current?.clientWidth ?? size.w))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout?.width, size.w])

  // new-node flash + the screen-reader change sentence
  useEffect(() => {
    if (!graph) return
    const before = prevGraph.current
    if (before) {
      const d = diff(before, graph)
      if (d.added.length && !reducedMotion()) {
        const ids = new Set(d.added)
        setFresh(ids)
        if (freshTimer.current) clearTimeout(freshTimer.current)
        freshTimer.current = setTimeout(() => setFresh(new Set()), FRESH_MS)
      }
      const sentence = sentenceOf(before, graph)
      if (sentence !== '') setSrSentence(sentence)
    }
    prevGraph.current = graph
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph])
  useEffect(() => () => void (freshTimer.current && clearTimeout(freshTimer.current)), [])

  // bring the selected node into view (keyboard or a Show-in-graph from elsewhere)
  useEffect(() => {
    if (!layout || !selectedId) return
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
    onSelect(id)
    onOpen?.(id)
  }

  const near = useMemo(() => {
    const s = new Set<string>()
    if (hotId && layout) {
      layout.links.concat(layout.edges as unknown as typeof layout.links).forEach((e) => {
        if (e.from === hotId) s.add(e.to)
        if (e.to === hotId) s.add(e.from)
      })
    }
    return s
  }, [hotId, layout])

  const banner = error ? error : badData && layout ? 'Showing the last good version.' : ''

  return (
    <div className={`wgpane${hotId ? ' ehot' : ''}`} data-mode={mode} data-view={view}>
      <div className="wghead">
        <span className="wgsum">{layout ? summaryOf(graph ?? { nodes: [] }).line : ''}</span>
        <span className={`wglive wglive-${live}`} title={live === 'live' ? 'Updates arrive as they happen' : live === 'polling' ? 'Checking every 2 seconds' : 'Not connected'}>
          {live === 'live' ? '● live' : live === 'polling' ? '○ polling' : '○ offline'}
        </span>
        <button type="button" className="wgfit linkbtn" onClick={goHome}>
          Fit
        </button>
      </div>

      {banner && (
        <div className="wgbanner" role="alert">
          <span>{banner}</span>
          {onRetry && (
            <button type="button" className="linkbtn" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      )}

      {view === 'list' ? (
        <GraphList graph={graph} selectedId={selectedId} unread={unread} fresh={fresh} onActivate={activate} />
      ) : (
        <div
          className={`wgstage${drag.current?.active ? ' panning' : ''}`}
          ref={stageRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onWheel={onWheel}
        >
          {layout && (
            <svg className="wgsvg" width={size.w || 1} height={size.h || 1} role="group" aria-label={props.title ?? (mode === 'chart' ? 'Org chart' : 'Workflow graph')}>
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
          )}
          {layout && layout.nodes.length === 0 && <p className="wgempty">Nothing to draw yet.</p>}
        </div>
      )}
      <div className="wgsr" aria-live="polite">
        {srSentence}
      </div>
    </div>
  )
}

const round = (n: number): number => Math.round(n * 100) / 100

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
  const look = statusLook(n.status)
  const chip = chipText(n)
  const cx = n.x + n.w / 2
  const cy = n.y + n.h / 2
  const two = chip.line2 !== ''
  const shown1 = fit(chip.line1, n.w, LABEL_SIZE)
  const shown2 = fit(chip.line2, n.w, SUB_SIZE)

  let stroke = look.stroke
  let strokeWidth = look.width
  let fill = look.fill
  let dash = look.dash
  if (mark?.mark === 'add') {
    stroke = 'var(--accent)'
    strokeWidth = 1.8
    dash = '5 3'
    fill = 'color-mix(in srgb, var(--accent) 12%, var(--surface))'
  } else if (mark?.mark === 'move') {
    stroke = 'var(--accent)'
    strokeWidth = 2.4
    dash = ''
  }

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

/* ---------------- the List view (the outline: the same tree as nested rows) ---------------- */
function GraphList({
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
  const rows = useMemo(() => {
    if (!graph) return []
    const tree = forest(graph.nodes)
    const byId = new Map(tree.nodes.map((n) => [n.id, n]))
    const out: Array<{ node: TreeNode; level: number }> = []
    const walk = (ids: string[], level: number): void => {
      ids.forEach((id) => {
        const node = byId.get(id)!
        out.push({ node, level })
        walk(tree.children.get(id) ?? [], level + 1)
      })
    }
    walk(tree.roots, 1)
    return out
  }, [graph])

  if (rows.length === 0) return <p className="wgempty">Nothing here yet.</p>
  return (
    <ul className="wgtree" role="tree">
      {rows.map(({ node, level }) => {
        const look = statusLook(node.status)
        const chip = chipText(node)
        const word = statusWord(look.status, node.kind, (node.meta as Record<string, unknown>)?.wait_on)
        return (
          <li key={node.id} role="treeitem" aria-level={level} className={`wgoitem k-${node.kind} st-${look.status}${fresh.has(node.id) ? ' wnew' : ''}`}>
            <button
              type="button"
              className={`wgobtn${node.id === selectedId ? ' sel' : ''}`}
              data-id={node.id}
              aria-current={node.id === selectedId ? 'true' : undefined}
              style={{ paddingLeft: 8 + (level - 1) * 16 }}
              onClick={() => onActivate(node.id)}
            >
              <span className="wgolab">{chip.line1}</span>
              {chip.line2 && <span className="wgosub">{chip.line2}</span>}
              {word && <span className="wgost">{word}</span>}
              {unread?.has(node.id) && <span className="wgounread" title="Unseen messages" />}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
