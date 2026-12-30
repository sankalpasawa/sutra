import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent, ReactElement, Ref } from 'react'
import { Button, IconButton } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { useMotion } from '../../lib/theme'
import { WebGLBoundary } from '../WebGLBoundary'
import type { Cam } from './camera'
import { clamp } from './camera'
import type { NestCircle } from './circle'
import { NestList } from './NestList'
import { NestWords } from './NestWords'
import type { OpenFiles } from './picture'
import { Stage } from './stage'
import type { Host, Inset } from './stage'
import { forgetWidths } from './text'
import './nest.css'

// Three.js is a chunk of its own: it is fetched when the first picture is drawn.
const NestCanvas = lazy(() => import('./NestCanvas'))

export interface NestControls {
  /** Lights the circle that is pointed at in a list beside the picture ('' for none). */
  light: (id: string) => void
}

export interface NestSceneProps {
  /** Circles that hold circles. The outermost one is the whole. */
  tree: NestCircle
  /** The circle you stand in; one that is not there is the whole. */
  at: string
  /** What the picture shows, for a reader who does not see it. */
  label: string
  width: number
  height: number
  inset: Inset
  count: string
  about?: string
  plan?: boolean
  open?: OpenFiles | null
  onStep: Host['onStep']
  /** The diamonds of a circle were pressed, `byKey` with the keyboard. */
  onFiles?: (id: string, byKey?: boolean) => void
  onShut?: Host['onShut']
  onThere?: Host['onThere']
  /** With this a single circle opens beside the picture when it is pressed; `picked` is the one that lies open there. */
  onOpen?: (id: string) => void
  picked?: string
  /** The camera left its place, or came back to it. */
  onAway?: (away: boolean) => void
  /** The circles cannot be drawn here and a list stands in their place (true), or they are drawn again (false). */
  onList?: (shown: boolean) => void
  controls?: Ref<NestControls>
}

const nothing = (): void => undefined
/** The circles from the whole down to the one with this id, without that one. */
function wayTo(tree: NestCircle, id: string): NestCircle[] {
  for (const k of tree.kids) {
    if (k.id === id) return [tree]
    const way = wayTo(k, id)
    if (way.length) return [tree, ...way]
  }
  return []
}

/** Circles that hold circles, for any tree: press one to step in, beside it to step out; wheel, drag and keys work too. */
export function NestScene(p: NestSceneProps): ReactElement {
  const now = useRef(p)
  now.current = p
  const box = useRef<HTMLDivElement>(null)
  const [stage] = useState(
    () =>
      new Stage(p.tree, {
        onStep: (id, free) => now.current.onStep(id, free),
        onFiles: (id) => (now.current.onFiles ?? nothing)(id),
        onShut: () => (now.current.onShut ?? nothing)(),
        onThere: (there) => (now.current.onThere ?? nothing)(there),
        ...(p.onOpen ? { onOpen: (id: string) => (now.current.onOpen ?? nothing)(id) } : {}),
      }),
  )
  const still = useMotion() !== 'all'
  const [held, setHeld] = useState('')
  // names without their circles say nothing: both come at once
  const [drawn, setDrawn] = useState(false)
  const onDrawn = useCallback(() => setDrawn(true), [])
  const way = useMemo(() => wayTo(p.tree, p.at), [p.tree, p.at])

  stage.setCalm(still)
  stage.count = p.count
  const first = useRef(true)
  useLayoutEffect(() => stage.resize(p.width, p.height, p.inset), [stage, p.width, p.height, p.inset])
  useLayoutEffect(() => {
    if (!first.current) stage.setTree(p.tree)
  }, [stage, p.tree])
  useLayoutEffect(() => stage.setPlan(p.plan === true), [stage, p.plan])
  useLayoutEffect(() => stage.setPicked(p.picked ?? ''), [stage, p.picked])
  useLayoutEffect(() => {
    // the first view is there at once; only what changes later is a flight
    if (first.current) stage.setCalm(true)
    stage.setAt(p.at)
    stage.setOpen(p.open ?? null)
    if (first.current) stage.settle()
    stage.setCalm(still)
    first.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `still` alone starts no flight
  }, [stage, p.at, p.open])
  useImperativeHandle(p.controls, () => ({ light: (id) => stage.light(id) }), [stage])

  const { onAway } = p
  const away = useRef(false)
  useEffect(() => {
    const look = (): void => {
      if (stage.away() !== away.current) onAway?.((away.current = !away.current))
    }
    return stage.subscribe(look)
  }, [stage, onAway])
  useEffect(() => {
    let gone = false
    void document.fonts?.ready.then(() => {
      if (gone) return
      forgetWidths()
      stage.redraw()
    })
    return () => void (gone = true)
  }, [stage])

  /* ---- the pointer ---- */
  const down = useRef<{ x: number; y: number; cam: Cam; far: boolean } | null>(null)
  /** The fingers on the picture. Two of them make it larger and smaller around the point between them. */
  const fingers = useRef(new Map<number, [number, number]>())
  const spot = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = (box.current as HTMLElement).getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const cursor = (name: string): void => void (box.current && (box.current.dataset.cursor = name))
  const drop = (): void => {
    const d = down.current
    down.current = null
    cursor('')
    if (d?.far) stage.dropped()
  }
  const onPointerDown = (e: PointerEvent<HTMLElement>): void => {
    if (e.button !== 0) return
    const [x, y] = spot(e)
    if (e.pointerType === 'touch') {
      fingers.current.set(e.pointerId, [x, y])
      if (fingers.current.size > 1) {
        e.currentTarget.setPointerCapture?.(e.pointerId)
        return drop()
      }
    }
    down.current = { x, y, cam: stage.camera(), far: false }
  }
  const pinch = (id: number, to: [number, number]): void => {
    const [a, b] = [...fingers.current.keys()], was = fingers.current
    if (p.open || a === undefined || b === undefined || !was.has(id)) return
    const apart = (): number => { const [m, n] = [was.get(a)!, was.get(b)!]; return Math.hypot(m[0] - n[0], m[1] - n[1]) }
    const before = apart()
    was.set(id, to)
    const [m, n] = [was.get(a)!, was.get(b)!]
    if (before > 0 && apart() > 0) stage.wheel(apart() / before, (m[0] + n[0]) / 2, (m[1] + n[1]) / 2)
  }
  const onPointerMove = (e: PointerEvent<HTMLElement>): void => {
    const [x, y] = spot(e)
    if (fingers.current.size > 1) return pinch(e.pointerId, [x, y])
    if (e.buttons === 0) drop() // the button was let go outside
    const d = down.current
    if (d && !p.open && (d.far || Math.hypot(x - d.x, y - d.y) > 4)) {
      if (!d.far) {
        d.far = true
        e.currentTarget.setPointerCapture?.(e.pointerId)
        cursor('hold')
      }
      stage.drag(d.cam, x - d.x, y - d.y)
    } else if (!d) cursor(stage.point(x, y) ? 'go' : '')
  }
  const onPointerUp = (e: PointerEvent): void => {
    fingers.current.delete(e.pointerId)
    const d = down.current
    drop()
    if (d && !d.far) stage.press(d.x, d.y)
  }
  const onPointerCancel = (e: PointerEvent): void => {
    fingers.current.delete(e.pointerId)
    down.current = null
  }
  useEffect(() => {
    const el = box.current
    if (!el) return // the list stands here
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      if (now.current.open) return void (e.deltaY > 0 && (now.current.onShut ?? nothing)())
      const [x, y] = spot(e), turn = clamp(e.deltaY * (e.deltaMode ? 30 : 1), -160, 160)
      stage.wheel(Math.exp(-turn * (e.ctrlKey ? 0.008 : 0.0022)), x, y)
    }
    el.addEventListener('wheel', wheel, { passive: false }) // React's own listener cannot stop the page from scrolling
    return () => el.removeEventListener('wheel', wheel)
  }, [stage])

  /* ---- the keys ---- */
  const byKeys = useRef<string | null>(null)
  useEffect(() => {
    const from = byKeys.current
    if (from === null) return
    byKeys.current = null
    box.current?.focus({ preventScroll: true })
    const find = (id: string | undefined): HTMLElement | null => (id === undefined ? null : (box.current?.querySelector<HTMLElement>(`[data-circle="${CSS.escape(id)}"]`) ?? null))
    // the buttons of the circles come with the next picture
    let wait = requestAnimationFrame(() => {
      wait = requestAnimationFrame(() => (find(from) ?? find(stage.focus.kids[0]?.c.id))?.focus({ preventScroll: true }))
    })
    return () => cancelAnimationFrame(wait)
  }, [stage, p.at, p.open])
  const stepIn = (id: string): void => {
    if (stage.into(id)) byKeys.current = ''
  }
  const stepOut = (): boolean => {
    byKeys.current = box.current?.contains(document.activeElement) ? stage.focus.c.id : null
    return stage.out()
  }
  const onKeyDown = (e: KeyboardEvent): void => {
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (e.key === 'Escape') {
      if (p.open) {
        byKeys.current = ''
        ;(p.onShut ?? nothing)()
      } else if (!stepOut()) return
    } else if (p.open) return
    else if (e.key === '+' || e.key === '=') stage.zoom(1.6)
    else if (e.key === '-') stage.zoom(1 / 1.6)
    else if (e.key === 'Home') stage.whole()
    else if (arrow) {
      const level = stage.picture.level, me = level.find((l) => l.node.c.id === (e.target as HTMLElement).dataset.circle) ?? level[0]
      if (!me) return
      const [dx, dy] = arrow as [number, number]
      const cost = (l: (typeof level)[number]): number => {
        const x = l.x - me.x, y = l.y - me.y, ahead = x * dx + y * dy
        return ahead > 1 ? Math.hypot(x, y) * (1 + 2 * (1 - ahead / Math.hypot(x, y))) : Infinity
      }
      const next = level.reduce((a, b) => (cost(b) < cost(a) ? b : a))
      if (cost(next) < Infinity) box.current?.querySelector<HTMLElement>(`[data-circle="${CSS.escape(next.node.c.id)}"]`)?.focus({ preventScroll: true })
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  const list = <NestList tree={p.tree} at={p.picked || p.at} onStep={(id) => p.onStep(id, false)} onOpen={p.onOpen} onFiles={p.onFiles} onShown={p.onList} />
  return (
    <WebGLBoundary fallback={list}>
      <div
        ref={box}
        className="nest"
        data-drawn={drawn}
        role="group"
        aria-label={p.label}
        tabIndex={-1}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => stage.light('')}
        onKeyDown={onKeyDown}
      >
        <Suspense fallback={null}>
          <NestCanvas stage={stage} onDrawn={onDrawn} />
        </Suspense>
        <NestWords stage={stage} count={p.count} about={p.about} held={held} onFiles={(id) => { byKeys.current = null; p.onFiles?.(id, true) }} onStep={stepIn} onHold={setHeld} />
      </div>
      {!p.open && way.length > 0 && (
        <nav className="nest-trail" aria-label="Step out">
          {way.map((c, i) => (
            <button key={c.id} type="button" className="btn ghost sm" style={{ marginLeft: i * 5 }} aria-label={`Step out to ${c.name}`} onClick={() => void stage.into(c.id)}>
              <Icon name={i ? 'nest' : 'box'} size={14} />
              <span className="k-ell">
                {c.tag && <span className="k-wt">{c.tag} </span>}
                {c.name}
              </span>
            </button>
          ))}
        </nav>
      )}
      {!p.open && (
        <div className="nest-zoom">
          <IconButton icon="minus" label="Zoom out" className="framed" onClick={() => stage.zoom(1 / 1.6)} />
          <IconButton icon="plus" label="Zoom in" className="framed" onClick={() => stage.zoom(1.6)} />
          <Button icon="fit" onClick={stage.whole}>
            Whole
          </Button>
        </div>
      )}
    </WebGLBoundary>
  )
}
