import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useReducedMotion } from 'framer-motion'
import { fetchRunMap } from '../../api/runMap'
import type { RunMap } from '../../api/runMap'
import { useTheme } from '../../lib/theme'
import { WebGLBoundary } from '../../three/WebGLBoundary'
import { actLabel, buildModel, buildScene, checksOf, clip, FN, nameOf, plain, plural, sceneBox, solarOf, teamName, tone, wnum, words } from './map/j2Map'
import type { FnKey, Model, Scene, Solar } from './map/j2Map'
import { paintGlyph, readMapPaint } from './map/j2Paint'
import type { Glyph, MapPaint, PaintKey } from './map/j2Paint'
import { fitView, Viewport } from './map/viewport'
import './map/j2-map.css'

// Three.js is code-split: the scene loads only when the Map tab draws.
const J2MapScene = lazy(() => import('../../three/J2MapScene'))

/** How often a running run's map is read again. */
export const MAP_POLL_MS = 5000

export type MapRead = { status: 'loading' } | { status: 'failed'; message: string } | { status: 'ready'; map: RunMap }

/** The run's map (GET /api/map), read again every few seconds while the run is working. A failed read after a good one keeps the good one. */
export function useRunMap(dept: string, run: string | undefined, live: boolean): { read: MapRead; reload: () => void } {
  const [read, setRead] = useState<MapRead>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    let gone = false
    const load = (): void => {
      fetchRunMap(dept, run).then(
        (map) => {
          if (gone) return
          setRead(
            map
              ? { status: 'ready', map }
              : {
                  status: 'failed',
                  message: 'The run answered with something that is not a map.',
                },
          )
        },
        (e: unknown) => {
          if (gone) return
          setRead((prev) =>
            prev.status === 'ready'
              ? prev
              : {
                  status: 'failed',
                  message: e instanceof Error ? e.message : String(e),
                },
          )
        },
      )
    }
    load()
    const timer = live ? window.setInterval(load, MAP_POLL_MS) : undefined
    return () => {
      gone = true
      if (timer !== undefined) window.clearInterval(timer)
    }
  }, [dept, run, live, nonce])
  const reload = useCallback(() => {
    setRead({ status: 'loading' })
    setNonce((n) => n + 1)
  }, [])
  return { read, reload }
}

const VIEW_KEY = 'sutra:map-view'
type ViewName = 'tree' | 'line'
function savedView(): ViewName {
  try {
    return localStorage.getItem(VIEW_KEY) === 'line' ? 'line' : 'tree'
  } catch {
    return 'tree'
  }
}

/* -------------------------------------------------------------- the legend -------------------------------------------------------------- */

function usePaint(): MapPaint | null {
  const { effective } = useTheme()
  const [P, setP] = useState<MapPaint | null>(null)
  useEffect(() => setP(readMapPaint()), [effective])
  return P
}

/** One J2 shape on a small canvas (the legend), painted by the same code as the map. */
function GlyphIcon({ g, P }: { g: Glyph; P: MapPaint }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, 28, 26)
    ctx.translate(14, 13)
    paintGlyph(ctx, g, P)
  }, [g, P])
  return <canvas ref={ref} width={56} height={52} className="jmap-icon" aria-hidden="true" />
}

function LineIcon({ colour, dash, P }: { colour: PaintKey; dash?: number[]; P: MapPaint }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, 28, 10)
    ctx.beginPath()
    ctx.moveTo(0, 5)
    ctx.lineTo(28, 5)
    ctx.strokeStyle = P.c[colour]
    ctx.lineWidth = dash ? 1.6 : 2.2
    ctx.setLineDash(dash ?? [])
    ctx.stroke()
  }, [colour, dash, P])
  return <canvas ref={ref} width={56} height={20} className="jmap-icon line" aria-hidden="true" />
}

const SHAPES: Array<[Glyph, string]> = [
  [{ t: 'charter', r: 9, status: 'filed' }, 'Charter: the plan every workflow reads'],
  [{ t: 'team', r: 9, status: 'filed', nw: 4 }, 'Team: the agents that ran a step (one dot per workflow, up to nine)'],
  [{ t: 'artifact', r: 9, status: 'filed' }, 'Artifact: a document, spec, site, app or file set'],
  [
    { t: 'fn', r: 9, status: 'filed', fn: 'identity', label: 'Identity' },
    'System function (Management layer): Identity, Adaptation, Priority, Coordination, Audit',
  ],
  [{ t: 'wf', r: 5, status: 'filed' }, 'Workflow (in an orbit)'],
  [{ t: 'file', r: 9, status: 'filed' }, 'File of an artifact (in its orbit)'],
  [{ t: 'input', r: 9, status: 'filed' }, 'Artifact read from another team (outer orbit)'],
]
const STATUSES = ['filed', 'done_unchecked', 'running', 'left_open', 'waiting_on_you', 'fault', 'not_made']

function Legend({ notRecorded }: { notRecorded: string[] }): ReactElement {
  const [open, setOpen] = useState(false)
  return (
    <details className="jmap-legend" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{`Legend · ${notRecorded.length} not recorded`}</summary>
      {open && <LegendKey />}
      <h4>Not recorded by this run</h4>
      <ul>
        {notRecorded.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </details>
  )
}

/** The shapes, statuses and lines, painted by the map's own painter (only once the legend is opened). */
function LegendKey(): ReactElement | null {
  const P = usePaint()
  if (!P) return null
  return (
    <>
      <h4>Shapes</h4>
      <div className="jmap-lg">
        {SHAPES.map(([g, l]) => (
          <div key={l}>
            <GlyphIcon g={g} P={P} />
            <span>{l}</span>
          </div>
        ))}
      </div>
      <h4>Status (colour means status only)</h4>
      <div className="jmap-lg">
        {STATUSES.map((s) => (
          <div key={s}>
            <GlyphIcon g={{ t: 'you', r: 8, status: s }} P={P} />
            <span>{words(s)}</span>
          </div>
        ))}
      </div>
      <h4>Lines (only where a record says so)</h4>
      <div className="jmap-lg">
        <div>
          <LineIcon colour="flow-in" P={P} />
          <span>into the node you point at (reads)</span>
        </div>
        <div>
          <LineIcon colour="flow-out" P={P} />
          <span>out of it (read by, made)</span>
        </div>
        <div>
          <LineIcon colour="acts" dash={[5, 4]} P={P} />
          <span>a function working on an artifact (wrote, audits)</span>
        </div>
        <div>
          <LineIcon colour="edge" dash={[2, 4]} P={P} />
          <span>messages between you and the functions</span>
        </div>
      </div>
    </>
  )
}

/* --------------------------------------------------------------- the panel --------------------------------------------------------------- */

type Act =
  | { kind: 'solar'; id: string }
  | { kind: 'tab'; tab: 'files' | 'how' }
  | { kind: 'agent'; fn: FnKey }
  | { kind: 'needs' }
  | { kind: 'selwf'; id: string }
  | { kind: 'close' }

const St = ({ s }: { s: string }): ReactElement => <span className={`jmap-st ${tone(s)}`}>{words(s)}</span>
const Say = ({ children }: { children: ReactNode }): ReactElement => <span className="jmap-say">{children}</span>
function Items({ xs }: { xs: ReactNode[] }): ReactElement {
  if (!xs.length) return <div className="jmap-v jmap-say">none recorded</div>
  return (
    <ul>
      {xs.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  )
}
function Acts({ list, on }: { list: Array<[string, Act, boolean?]>; on: (a: Act) => void }): ReactElement {
  return (
    <div className="jmap-acts">
      {list.map(([label, a, primary]) => (
        <button key={label} type="button" className={`btn${primary ? ' primary' : ''}`} onClick={() => on(a)}>
          {label}
        </button>
      ))}
    </div>
  )
}

function Panel({ M, id, scene, on }: { M: Model; id: string; scene: Scene; on: (a: Act) => void }): ReactElement | null {
  const wfLink = (w: string): ReactNode =>
    M.wf[w] ? (
      <button type="button" className="jmap-link" onClick={() => on({ kind: 'selwf', id: w })}>
        {`${w} · ${M.wf[w].label}`}
      </button>
    ) : (
      w
    )
  let title = ''
  let body: ReactNode = null
  if (id.startsWith('wf:')) {
    const w = M.wf[id.slice(3)]
    if (!w) return null
    title = `${w.id} · ${w.label}`
    body = (
      <>
        <div className="jmap-v">
          <St s={w.shown} />
          {w.checks.run ? ` · ${w.checks.passed} of ${w.checks.run} checks passed` : ' · no checks recorded'}
        </div>
        <div className="jmap-k">Team</div>
        <div className="jmap-v">{w.team ? teamName(M.by[w.team].persona) : <Say>not recorded</Say>}</div>
        <div className="jmap-k">Makes</div>
        <div className="jmap-v">{w.box && M.by[w.box] ? M.by[w.box].label : <Say>not placed on an artifact (the run did not record one)</Say>}</div>
        <div className="jmap-k">{`Reads (${w.reads.length})`}</div>
        <Items xs={w.reads.map(wfLink)} />
        <div className="jmap-k">{`Read by (${w.readBy.length})`}</div>
        <Items xs={w.readBy.map(wfLink)} />
        <div className="jmap-k">Recorded</div>
        <div className="jmap-v jmap-say">{`workflows.json: ${w.status}${w.atoms ? ` · its atom: ${w.atoms}` : ''}`}</div>
        <Acts
          on={on}
          list={[
            ['Open its orbit', { kind: 'solar', id }, true],
            ['Open in How it was made', { kind: 'tab', tab: 'how' }],
          ]}
        />
      </>
    )
  } else if (id.startsWith('file:')) {
    const f = id.slice(5)
    const sun = scene.nodes[0]
    title = f.split('/').pop() ?? f
    body = (
      <>
        <div className="jmap-v">{f}</div>
        <div className="jmap-k">Part of</div>
        <div className="jmap-v">{M.by[sun.id]?.label ?? ''}</div>
        <div className="jmap-k">Written by</div>
        <div className="jmap-v jmap-say">which workflow wrote this file is not recorded</div>
        <Acts on={on} list={[['Open in Files', { kind: 'tab', tab: 'files' }, true]]} />
      </>
    )
  } else {
    const n = M.by[id]
    if (!n) return null
    if (n.kind === 'function') {
      const k = id.slice(3) as FnKey
      const F = FN[k]
      if (!F) return null
      title = F.name
      const talk = M.talks.filter((e) => e.from === id || e.to === id)
      body = (
        <>
          <div className="jmap-v">{F.does}</div>
          <div className="jmap-k">State</div>
          <div className="jmap-v">{`${n.status === 'idle' ? 'idle' : words(n.status)}${n.waitOn ? ` on ${n.waitOn}` : ''}`}</div>
          {n.detail && <div className="jmap-v jmap-say">{`“${clip(plain(n.detail.replace(/^last seen:\s*/, '')), 220)}”`}</div>}
          <div className="jmap-k">Work</div>
          <div className="jmap-v">
            {`${n.calls ? plural(n.calls, 'AI call') : 'no AI calls recorded'}${n.seconds ? ` · ${Math.round(n.seconds)} s` : ''}${n.tokens.input || n.tokens.output ? ` · ${n.tokens.input.toLocaleString()} tokens in, ${n.tokens.output.toLocaleString()} out` : ''}`}
          </div>
          <div className="jmap-k">Talks to</div>
          <Items xs={talk.map((e) => (e.from === id ? `${nameOf(M, e.to)} · ${e.n ?? 0} sent` : `${nameOf(M, e.from)} · ${e.n ?? 0} received`))} />
          <div className="jmap-k">Works on</div>
          <Items xs={M.acts.filter((e) => e.from === id).map((e) => `${M.by[e.to].label} · ${actLabel(e)}`)} />
          <Acts on={on} list={[['See conversation and thinking', { kind: 'agent', fn: k }, true]]} />
        </>
      )
    } else if (n.kind === 'person') {
      title = 'You'
      body = (
        <>
          <div className="jmap-v">{plain(n.detail)}</div>
          <div className="jmap-k">Talks to</div>
          <Items
            xs={M.talks
              .filter((e) => e.from === id || e.to === id)
              .map((e) => (e.from === id ? `Identity · ${e.n ?? 0} from you` : `${nameOf(M, e.from)} · ${e.n ?? 0} to you`))}
          />
          <Acts on={on} list={[['Show what needs you', { kind: 'needs' }, true]]} />
        </>
      )
    } else if (n.kind === 'engine') {
      title = teamName(n.persona)
      body = (
        <>
          <div className="jmap-v">
            <St s={n.status} />
            {` · ${plural(n.workflows.length, 'workflow')}`}
          </div>
          <div className="jmap-k">Made</div>
          <div className="jmap-v">{M.made[id] ? M.by[M.made[id]].label : <Say>not recorded</Say>}</div>
          <div className="jmap-k">Read</div>
          <Items xs={M.L.filter((e) => e.to === id).map((e) => M.by[e.from].label)} />
          <div className="jmap-k">Workflows</div>
          <Items xs={n.workflows.map(wfLink)} />
          <Acts on={on} list={[['Open its workflows', { kind: 'solar', id }, true]]} />
        </>
      )
    } else {
      const c = checksOf(M, id)
      const charter = id === 'work:charter'
      title = n.label
      body = (
        <>
          <div className="jmap-v">
            <St s={n.status} />
            {`${n.tag && n.tag !== n.label ? ` · ${n.tag}` : ''} · ${n.version ? `version ${n.version}` : 'version not recorded'}`}
          </div>
          {c.run > 0 && <div className="jmap-v">{`${c.passed} of ${c.run} checks passed (its workflows)`}</div>}
          {n.note && <div className="jmap-v jmap-say">{n.note}</div>}
          <div className="jmap-k">Made by</div>
          <div className="jmap-v">
            {M.madeBy[id] ? (
              `${teamName(M.by[M.madeBy[id]].persona)} · ${plural(n.workflows.length, 'workflow')}`
            ) : charter ? (
              'Identity wrote it'
            ) : (
              <Say>not recorded</Say>
            )}
          </div>
          <div className="jmap-k">Read by</div>
          <Items xs={M.L.filter((e) => e.from === id && M.by[e.to].kind === 'engine').map((e) => teamName(M.by[e.to].persona))} />
          <div className="jmap-k">Functions</div>
          <Items xs={M.acts.filter((e) => e.to === id).map((e) => `${nameOf(M, e.from)} · ${actLabel(e)}`)} />
          {n.files.length > 0 && (
            <>
              <div className="jmap-k">{`Files (${n.files.length})`}</div>
              <Items xs={n.files} />
            </>
          )}
          <Acts
            on={on}
            list={[
              ...(charter ? [] : [['Open its orbit', { kind: 'solar', id } as Act, true] as [string, Act, boolean]]),
              ['Open in Files', { kind: 'tab', tab: 'files' }, charter],
            ]}
          />
        </>
      )
    }
  }
  return (
    <aside className="jmap-panel" aria-live="polite" aria-label={title}>
      <div className="jmap-ph">
        <b>{title}</b>
        <button type="button" className="jmap-link" onClick={() => on({ kind: 'close' })}>
          Close (Esc)
        </button>
      </div>
      {body}
    </aside>
  )
}

/* ---------------------------------------------------------------- the tab ---------------------------------------------------------------- */

interface Saved {
  solar: Solar | null
  focus: string
  view: ViewName
}

/** The Map tab (D682, drawn in the J2 look since D713): the run's work as a Tree (Charter on top, each team above what it made, the
 *  Management layer above that) or a Line, and the orbit of a team, an artifact or a workflow, all from the run's own records (GET
 *  /api/map). Read only: it reads the map and draws it; it starts, stops and changes nothing. */
export function MapTab({ dept, run, live }: { dept: string; run: string | undefined; live: boolean }): ReactElement {
  const { read, reload } = useRunMap(dept, run, live)
  const [, setParams] = useSearchParams()
  const navigate = useNavigate()
  const reduce = useReducedMotion() ?? false
  const [view, setView] = useState<ViewName>(savedView)
  const [focus, setFocus] = useState('')
  const [solar, setSolar] = useState<Solar | null>(null)
  const [stack, setStack] = useState<Saved[]>([])
  const [sel, setSel] = useState('')
  const [mgmt, setMgmt] = useState(true)
  const [chords, setChords] = useState(true)
  const [find, setFind] = useState('')
  const [from, setFrom] = useState('')
  const [keyLit, setKeyLit] = useState('')
  const [fitNonce, setFitNonce] = useState(0)
  const [pct, setPct] = useState(100)
  const viewport = useMemo(() => new Viewport(), [])
  const stage = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const findRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLElement>(null)
  const moved = useRef(0)
  const fitted = useRef(false)

  // the model changes only when the map's records do (a live run is read every few seconds)
  const mapKey = read.status === 'ready' ? JSON.stringify(read.map) : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the records, not on the object
  const M = useMemo(() => (read.status === 'ready' ? buildModel(read.map) : null), [mapKey])
  const scene = useMemo(() => (M ? buildScene(M, { view, focus, solar, mgmt, chords }) : null), [M, view, focus, solar, mgmt, chords])
  const panelId = scene && sel && scene.at[sel] ? sel : focus && !solar && scene?.at[focus] ? focus : ''
  const q = find.trim().toLowerCase()
  const found = useMemo(
    () => new Set(q && scene ? scene.nodes.filter((n) => `${n.label} ${n.sub}`.toLowerCase().includes(q)).map((n) => n.id) : []),
    [q, scene],
  )

  useEffect(() => viewport.listen(() => setPct(Math.round(viewport.v.k * 100))), [viewport])

  const fitTarget = useCallback(() => {
    if (!scene) return null
    const w = viewport.w
    const right = panelRef.current && w > 760 ? panelRef.current.offsetWidth + 24 : 0
    return fitView(sceneBox(scene), w, viewport.h, right)
  }, [scene, viewport])

  // the stage's size; the first time the map has a size and a scene it is fitted at once. Only a real change of size refits: new records from a live run
  // keep the owner's pan and zoom (the observer is not made again for them, and its first call, with the same size, does nothing).
  const fitRef = useRef(fitTarget)
  fitRef.current = fitTarget
  useLayoutEffect(() => {
    const el = stage.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let t = 0
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === viewport.w && el.clientHeight === viewport.h) return
      viewport.resize(el.clientWidth, el.clientHeight)
      window.clearTimeout(t)
      t = window.setTimeout(() => {
        const f = fitRef.current()
        if (f) viewport.tween(f, reduce)
      }, 150)
    })
    ro.observe(el)
    viewport.resize(el.clientWidth, el.clientHeight)
    return () => {
      ro.disconnect()
      window.clearTimeout(t)
    }
  }, [viewport, reduce, scene !== null])
  useLayoutEffect(() => {
    if (fitted.current || !scene || viewport.w === 0) return
    const f = fitTarget()
    if (f) {
      viewport.set(f)
      fitted.current = true
    }
  })
  useEffect(() => {
    if (fitNonce === 0) return
    const id = requestAnimationFrame(() => {
      const f = fitTarget()
      if (f) viewport.tween(f, reduce)
    })
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a change of layout refits, once
  }, [fitNonce])

  // drag to pan, wheel or pinch to zoom
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const pts = new Map<number, [number, number]>()
    let last: [number, number] = [0, 0]
    let pinch = 0
    const rect = (): DOMRect => el.getBoundingClientRect()
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const r = rect()
      viewport.zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top)
    }
    const down = (e: PointerEvent): void => {
      pts.set(e.pointerId, [e.clientX, e.clientY])
      moved.current = 0
      last = [e.clientX, e.clientY]
      if (pts.size === 2) {
        const [a, b] = [...pts.values()]
        pinch = Math.hypot(a[0] - b[0], a[1] - b[1])
      }
    }
    const move = (e: PointerEvent): void => {
      if (!pts.has(e.pointerId)) return
      pts.set(e.pointerId, [e.clientX, e.clientY])
      if (pts.size === 2) {
        const [a, b] = [...pts.values()]
        const d = Math.hypot(a[0] - b[0], a[1] - b[1])
        const r = rect()
        if (pinch) viewport.zoomAt(d / pinch, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top)
        pinch = d
        moved.current += 10
        return
      }
      const dx = e.clientX - last[0]
      const dy = e.clientY - last[1]
      last = [e.clientX, e.clientY]
      moved.current += Math.abs(dx) + Math.abs(dy)
      if (moved.current > 4) {
        if (!el.hasPointerCapture(e.pointerId)) el.setPointerCapture(e.pointerId)
        el.classList.add('grabbing')
        viewport.pan(dx, dy)
      }
    }
    const up = (e: PointerEvent): void => {
      pts.delete(e.pointerId)
      if (pts.size < 2) pinch = 0
      el.classList.remove('grabbing')
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
  }, [viewport, scene !== null])

  /* ------------------------------------------------------------ what a click does ------------------------------------------------------------ */

  const go = (change: () => void, grow = ''): void => {
    change()
    setSel('')
    setFrom(grow)
    setFitNonce((n) => n + 1)
  }
  const openSolar = (id: string, grow?: string): void => {
    if (!M) return
    go(() => {
      setStack((s) => [...s, { solar, focus, view }])
      setSolar(solarOf(M, id))
    }, grow ?? id)
  }
  const back = (): void => {
    if (solar) {
      const p = stack[stack.length - 1]
      go(() => {
        setStack((s) => s.slice(0, -1))
        setSolar(p?.solar ?? null)
        setFocus(p?.focus ?? '')
        setView(p?.view ?? view)
      }, scene?.nodes[0]?.k ?? '')
      return
    }
    if (focus) {
      const f = focus
      go(() => setFocus(''), f)
      return
    }
    if (sel) setSel('')
  }
  const keepClear = (id: string): void => {
    requestAnimationFrame(() => {
      const n = scene?.at[id]
      const P = panelRef.current
      const w = viewport.w
      if (!n || !P || w <= 760) return
      const { x, y, k } = viewport.v
      const sx = x + n.x * k
      const sy = y + n.y * k
      const edge = w - P.offsetWidth - 70
      const h = viewport.h
      if (sx > edge || sy < 20 || sy > h - 20)
        viewport.tween(
          {
            k,
            x: x - Math.max(0, sx - edge),
            y: y - (sy < 20 ? sy - 60 : sy > h - 20 ? sy - h + 60 : 0),
          },
          reduce,
        )
    })
  }
  const select = (id: string): void => {
    setSel(id)
    keepClear(id)
  }
  const clickNode = (id: string): void => {
    const n = scene?.at[id]
    if (!scene || !n) return
    const t = n.t
    if (!solar && view === 'tree') {
      if (t === 'team') {
        if (focus === id) return openSolar(id)
        return go(() => setFocus(id), id)
      }
      if (t === 'artifact') return openSolar(id)
      if (focus && n.dim) return go(() => setFocus(''), focus)
      return select(id)
    }
    if (view === 'line' && !solar) {
      if ((t === 'team' || t === 'artifact') && sel === id) return openSolar(id)
      return select(id)
    }
    // inside an orbit: the first click lights a node, the second opens its own orbit
    if (id === scene.nodes[0].id) return select(id)
    if ((t === 'wf' || t === 'artifact' || t === 'input' || t === 'team' || t === 'charter') && sel === id && id !== 'work:charter') return openSolar(id)
    return select(id)
  }
  const onEmpty = (): void => {
    if (moved.current > 4) return
    if (focus && !solar) return back()
    if (sel) setSel('')
  }
  const act = (a: Act): void => {
    if (a.kind === 'close') {
      setSel('')
      if (focus && !solar) back()
    } else if (a.kind === 'solar') openSolar(a.id)
    else if (a.kind === 'selwf') {
      const id = `wf:${a.id}`
      if (scene?.at[id]) select(id)
      else openSolar(id)
    } else if (a.kind === 'tab')
      setParams((p) => {
        const n = new URLSearchParams(p)
        n.set('tab', a.tab)
        return n
      })
    else if (a.kind === 'agent')
      setParams((p) => {
        const n = new URLSearchParams(p)
        n.set('agent', a.fn)
        return n
      })
    else navigate('/attention')
  }
  const pickView = (v: ViewName): void => {
    if (view === v && !solar) return
    go(() => {
      setView(v)
      setSolar(null)
      setFocus('')
      setStack([])
      try {
        localStorage.setItem(VIEW_KEY, v)
      } catch {
        /* kept for this page only */
      }
    })
  }
  const doFind = (value: string): void => {
    setFind(value)
    const s = value.trim().toLowerCase()
    const hit = s && scene ? scene.nodes.find((n) => `${n.label} ${n.sub}`.toLowerCase().includes(s)) : undefined
    if (hit) {
      const k = Math.max(viewport.v.k, 0.9)
      viewport.tween({ k, x: viewport.w / 2 - hit.x * k, y: viewport.h / 2 - hit.y * k }, reduce)
    }
  }

  const backRef = useRef(back)
  backRef.current = back
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // Esc walks the map back only when the keys are the map's: focus inside the map, or on nothing (after a click on the canvas). Esc in another
      // panel (the agent panel, the chat, a dialog) is that panel's.
      const t = e.target instanceof Node ? e.target : null
      if (t && t !== document.body && !rootRef.current?.contains(t)) return
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      if (document.activeElement === findRef.current && findRef.current?.value) {
        setFind('')
        return
      }
      backRef.current()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  if (read.status === 'loading') {
    return (
      <p className="team-none" role="status">
        Reading the map…
      </p>
    )
  }
  if (read.status === 'failed' || !M || !scene) {
    return (
      <div className="jmap-empty" role="alert">
        <p>{`The map of this run could not be read. ${read.status === 'failed' ? read.message : ''}`.trim()}</p>
        <button type="button" className="btn" onClick={reload}>
          Try again
        </button>
      </div>
    )
  }
  const work = M.order.filter((id) => M.by[id].kind === 'work' || M.by[id].kind === 'engine').length + Object.keys(M.wf).length
  if (work === 0) {
    return (
      <div className="jmap-empty" role="status">
        <p>Nothing to map yet. Artifacts and workflows appear here as the team plans and makes them.</p>
      </div>
    )
  }

  const state = read.map.state
  const c = read.map.checks
  const stateTone = /crash|stop|fault/i.test(state) ? 'bad' : /open|wait/i.test(state) ? 'warn' : ''
  const label = scene.where ? `Map: ${scene.where}` : `Map of the run, ${view} view`
  const list = (
    <ul className="jmap-list">
      {scene.nodes.map((n) => (
        <li key={n.k}>
          <button type="button" className={n.id === sel ? 'on' : ''} aria-pressed={n.id === sel} onClick={() => clickNode(n.id)}>
            <b>{n.label}</b>
            {n.sub && <small>{n.sub}</small>}
          </button>
        </li>
      ))}
    </ul>
  )
  const talk = [...M.talks].sort((a, b) => (b.n ?? 0) - (a.n ?? 0))
  const ws = Object.values(M.wf).sort((a, b) => wnum(a.id) - wnum(b.id))
  const wfLink = (w: string): ReactNode => (
    <button type="button" className="jmap-link" onClick={() => act({ kind: 'selwf', id: w })}>
      {`${w} · ${M.wf[w].label}`}
    </button>
  )

  return (
    <section ref={rootRef} className="jmap" aria-label="Map">
      <div className="jmap-head">
        <h2>Map</h2>
        <span className={`jmap-chip ${stateTone}`}>{state || 'not recorded'}</span>
        <span className={`jmap-chip ${!c.run ? '' : c.passed === c.run ? 'ok' : 'warn'}`}>
          {c.run ? `${c.passed} of ${c.run} checks passed` : 'No checks yet'}
        </span>
        <span className="jmap-grow" />
        <div className="jmap-seg" role="group" aria-label="Map view">
          {(['tree', 'line'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={!solar && view === v} onClick={() => pickView(v)}>
              {v === 'tree' ? 'Tree' : 'Line'}
            </button>
          ))}
        </div>
      </div>
      <div className="jmap-tools">
        {(solar || focus) && (
          <button type="button" className="btn" onClick={back}>
            Back
          </button>
        )}
        <button type="button" className="btn" aria-label="Zoom in" onClick={() => viewport.zoomAt(1.25, viewport.w / 2, viewport.h / 2)}>
          +
        </button>
        <button type="button" className="btn" aria-label="Zoom out" onClick={() => viewport.zoomAt(0.8, viewport.w / 2, viewport.h / 2)}>
          −
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            const f = fitTarget()
            if (f) viewport.tween(f, reduce)
          }}
        >
          Fit
        </button>
        <span>{`${pct}%`}</span>
        <input
          ref={findRef}
          type="search"
          value={find}
          placeholder="Find a node"
          aria-label="Find a node"
          onChange={(e) => doFind(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const hit = scene.nodes.find((n) => found.has(n.id))
              if (hit) clickNode(hit.id)
            }
          }}
        />
        {!solar && view === 'tree' && (
          <label>
            <input type="checkbox" checked={mgmt} onChange={(e) => go(() => setMgmt(e.target.checked))} /> Management layer
          </label>
        )}
        {solar?.kind === 'team' && (
          <label>
            <input type="checkbox" checked={chords} onChange={(e) => setChords(e.target.checked)} /> Reads between workflows
          </label>
        )}
        <span className="jmap-hint">{scene.hint}</span>
      </div>
      {scene.where && <div className="jmap-where">{scene.where}</div>}
      <div className="jmap-box">
        <div className="jmap-stage" ref={stage}>
          <WebGLBoundary fallback={list}>
            <Suspense fallback={<div className="graph-loading">Drawing the map…</div>}>
              <J2MapScene
                scene={scene}
                viewport={viewport}
                sel={sel}
                focusLit={keyLit}
                found={found}
                from={from}
                reduce={reduce}
                label={label}
                onPick={clickNode}
                onEmpty={onEmpty}
              />
            </Suspense>
          </WebGLBoundary>
        </div>
        <ul className="sr-only" aria-label="Nodes of the map">
          {scene.nodes.map((n) => (
            <li key={n.k}>
              <button type="button" onFocus={() => setKeyLit(n.id)} onBlur={() => setKeyLit('')} onClick={() => clickNode(n.id)}>
                {`${n.label}${n.sub ? `, ${n.sub}` : ''}`}
              </button>
            </li>
          ))}
        </ul>
        {panelId && (
          <div ref={panelRef} className="jmap-panel-wrap">
            <Panel M={M} id={panelId} scene={scene} on={act} />
          </div>
        )}
        <Legend notRecorded={M.map.notRecorded} />
      </div>
      <div className="jmap-under">
        <details>
          <summary>Messages between you and the functions (speaks to)</summary>
          <table>
            <thead>
              <tr>
                <th>From</th>
                <th>To</th>
                <th>Messages</th>
                <th>Record</th>
              </tr>
            </thead>
            <tbody>
              {talk.map((e) => (
                <tr key={`${e.from}>${e.to}`}>
                  <td>{nameOf(M, e.from)}</td>
                  <td>{nameOf(M, e.to)}</td>
                  <td>{e.n ?? 0}</td>
                  <td className="jmap-notes">{e.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <details>
          <summary>{`Workflows (${ws.length}${M.unplaced.length ? `, ${M.unplaced.length} not placed on an artifact` : ''})`}</summary>
          <table>
            <thead>
              <tr>
                <th>Workflow</th>
                <th>Team</th>
                <th>Makes</th>
                <th>Status</th>
                <th>Checks</th>
                <th>Reads</th>
              </tr>
            </thead>
            <tbody>
              {ws.map((w) => (
                <tr key={w.id}>
                  <td>{wfLink(w.id)}</td>
                  <td>{w.team ? teamName(M.by[w.team].persona) : <span className="jmap-notes">not recorded</span>}</td>
                  <td>{w.box && M.by[w.box] ? M.by[w.box].label : <span className="jmap-notes">not placed</span>}</td>
                  <td>
                    <St s={w.shown} />
                  </td>
                  <td>{w.checks.run ? `${w.checks.passed}/${w.checks.run}` : '–'}</td>
                  <td className="jmap-notes">{w.reads.join(', ') || '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
    </section>
  )
}
