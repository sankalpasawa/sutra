import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, Ref } from 'react'
import { Icon } from '../../components/ui/Icon'
import { useMotion } from '../../lib/theme'
import { refetchable } from '../refetchable'
import { WebGLBoundary } from '../WebGLBoundary'
import type { NestCircle } from './circle'
import { NestList } from './NestList'
import { NestWords } from './NestWords'
import type { OpenFiles } from './picture'
import { Stage } from './stage'
import type { Host, Inset } from './stage'
import { forgetWidths } from './text'
import { usePointer } from './usePointer'
import { ZoomButtons, zoomKey } from './ZoomButtons'
import './nest.css'

// Three.js is a chunk of its own: it is fetched when the first picture is drawn.
const useCanvas = refetchable(() => lazy(() => import('./NestCanvas')))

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
  const hand = usePointer(box, stage, {
    fixed: Boolean(p.open),
    press: (x, y) => stage.press(x, y),
    over: (x, y) => stage.point(x, y),
    dropped: stage.dropped,
    onWheel: (dy) => void (dy > 0 && (p.onShut ?? nothing)()),
  })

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
    } else if (!zoomKey(stage, e.key)) return
    e.preventDefault()
    e.stopPropagation()
  }

  const [NestCanvas, fetchAgain] = useCanvas()
  const list = <NestList tree={p.tree} at={p.picked || p.at} onStep={(id) => p.onStep(id, false)} onOpen={p.onOpen} onFiles={p.onFiles} onShown={p.onList} />
  return (
    <WebGLBoundary fallback={list} onAgain={fetchAgain}>
      <div
        ref={box}
        className="nest"
        data-drawn={drawn}
        role="group"
        aria-label={p.label}
        tabIndex={-1}
        {...hand}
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
      {!p.open && <ZoomButtons stage={stage} />}
    </WebGLBoundary>
  )
}
