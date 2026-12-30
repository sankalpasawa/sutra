import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent, PointerEvent, ReactElement, ReactNode, Ref } from 'react'
import { Button, IconButton } from '../../components/ui/Button'
import { useMotion } from '../../lib/theme'
import type { Cam } from '../nest/camera'
import { clamp } from '../nest/camera'
import type { Inset } from '../nest/stage'
import { WebGLBoundary } from '../WebGLBoundary'
import type { NoteMap } from './noteMap'
import { NoteStage } from './noteStage'
import '../nest/nest.css'
import './notes.css'

// Three.js is a chunk of its own: it is fetched when the first picture is drawn.
const Paper = lazy(() => import('../nest/NestCanvas'))

export interface NoteControls {
  /** Names the note that is pointed at in a list beside the picture ('' for none). */
  light: (id: string) => void
}

/** The names over the canvas. A project's name is a button that goes to it; a note is pressed in the picture, or in a list beside it. */
function Names({ stage, onRound }: { stage: NoteStage; onRound: (id: string) => void }): ReactElement {
  const said = useSyncExternalStore(stage.subscribe, stage.now)
  return (
    <div className="nm-words">
      {said.map((s) => {
        const at = { transform: `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%)`, maxWidth: s.w }
        return s.kind === 'round' ? (
          <button key={s.id} type="button" className={`nm-round${s.over ? ' over' : ''}`} style={at} title={s.name} aria-label={s.name} onPointerDown={(e) => e.stopPropagation()} onClick={() => onRound(s.id)}>
            {s.lines?.map((l, i) => <span key={i}>{l}</span>)}
          </button>
        ) : (
          <span key={`${s.kind} ${s.id}`} className={`nm-${s.kind}`} style={at} aria-hidden="true">
            {s.name}
          </span>
        )
      })}
    </div>
  )
}

/** Notes as points and links as lines. With `still` it is a small picture that stands as it is; else wheel, drag and the keys move it. */
export function NoteScene({ map, label, width, height, inset, picked = '', lit = null, still, onNote, fallback, controls }: {
  map: NoteMap
  label: string
  width: number
  height: number
  inset: Inset
  picked?: string
  lit?: ReadonlySet<string> | null
  still?: boolean
  /** A note was pressed; '' is a press beside all of them. */
  onNote: (id: string) => void
  /** What stands here when the picture cannot be drawn. */
  fallback: ReactNode
  controls?: Ref<NoteControls>
}): ReactElement {
  const [stage] = useState(() => new NoteStage(map)), box = useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = useState(false)
  const onDrawn = useCallback(() => setDrawn(true), [])
  stage.calm = useMotion() !== 'all'
  useLayoutEffect(() => stage.setMap(map), [stage, map])
  useLayoutEffect(() => stage.resize(width, height, inset), [stage, width, height, inset])
  useLayoutEffect(() => stage.setPicked(picked), [stage, picked])
  useLayoutEffect(() => stage.setLit(lit), [stage, lit])
  useImperativeHandle(controls, () => ({ light: (id) => stage.light(id) }), [stage])

  const down = useRef<{ x: number; y: number; cam: Cam; far: boolean } | null>(null)
  const spot = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = (box.current as HTMLElement).getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const cursor = (name: string): void => void (box.current && (box.current.dataset.cursor = name))
  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return
    const [x, y] = spot(e)
    down.current = { x, y, cam: stage.camera(), far: false }
  }
  const onPointerMove = (e: PointerEvent<HTMLElement>): void => {
    const d = down.current, [x, y] = spot(e)
    if (d && !still && (d.far || Math.hypot(x - d.x, y - d.y) > 4)) {
      if (!d.far) {
        d.far = true
        e.currentTarget.setPointerCapture?.(e.pointerId)
        cursor('hold')
      }
      stage.drag(d.cam, x - d.x, y - d.y)
    } else if (!d) {
      const on = stage.point(x, y), name = still ? '' : on ? '' : stage.roundAt(x, y)
      cursor(on ? 'go' : '')
      if (e.currentTarget.title !== name) e.currentTarget.title = name
    }
  }
  const onPointerUp = (): void => {
    const d = down.current
    down.current = null
    cursor('')
    if (d && !d.far) onNote(stage.noteAt(d.x, d.y))
  }
  useEffect(() => {
    const el = box.current
    if (!el || still) return
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const [x, y] = spot(e), turn = clamp(e.deltaY * (e.deltaMode ? 30 : 1), -160, 160)
      stage.wheel(Math.exp(-turn * (e.ctrlKey ? 0.008 : 0.0022)), x, y)
    }
    el.addEventListener('wheel', wheel, { passive: false }) // React's own listener cannot stop the page from scrolling
    return () => el.removeEventListener('wheel', wheel)
  }, [stage, still])
  const onKeyDown = (e: KeyboardEvent): void => {
    const step = { ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] }[e.key]
    if (step) stage.push(step[0] as number, step[1] as number)
    else if (e.key === '+' || e.key === '=') stage.zoom(1.6)
    else if (e.key === '-') stage.zoom(1 / 1.6)
    else if (e.key === 'Home') stage.whole()
    else return
    e.preventDefault()
  }

  return (
    <WebGLBoundary fallback={fallback}>
      <div
        ref={box}
        className={`nm${still ? ' still' : ''}`}
        data-drawn={drawn}
        role={still ? 'img' : 'group'}
        aria-label={label}
        tabIndex={still ? undefined : 0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => void (down.current = null)}
        onPointerLeave={() => stage.light('')}
        onKeyDown={still ? undefined : onKeyDown}
      >
        <Suspense fallback={null}>
          <Paper stage={stage} onDrawn={onDrawn} />
        </Suspense>
        <Names stage={stage} onRound={(id) => stage.goRound(id)} />
      </div>
      {!still && (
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
