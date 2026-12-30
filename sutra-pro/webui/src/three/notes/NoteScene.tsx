import { lazy, Suspense, useCallback, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode, Ref } from 'react'
import { useMotion } from '../../lib/theme'
import { ZoomButtons, zoomKey } from '../nest/ZoomButtons'
import type { Inset } from '../nest/stage'
import { usePointer } from '../nest/usePointer'
import { refetchable } from '../refetchable'
import { WebGLBoundary } from '../WebGLBoundary'
import type { NoteMap } from './noteMap'
import { NoteStage } from './noteStage'
import '../nest/nest.css'
import './notes.css'

// Three.js is a chunk of its own: it is fetched when the first picture is drawn.
const useCanvas = refetchable(() => lazy(() => import('../nest/NestCanvas')))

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

/** Notes as points and links as lines. With `still` it is a small picture that stands as it is; else wheel, drag, two fingers and the keys move it. */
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

  const hand = usePointer(box, stage, {
    fixed: still === true,
    press: (x, y) => onNote(stage.noteAt(x, y)),
    over: (x, y) => {
      const on = stage.point(x, y), name = still || on ? '' : stage.roundAt(x, y), el = box.current
      if (el && el.title !== name) el.title = name
      return on
    },
  })
  const onKeyDown = (e: KeyboardEvent): void => {
    const step = { ArrowLeft: [-80, 0], ArrowRight: [80, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] }[e.key]
    if (step) stage.push(step[0] as number, step[1] as number)
    else if (!zoomKey(stage, e.key)) return
    e.preventDefault()
  }

  const [Paper, fetchAgain] = useCanvas()
  return (
    <WebGLBoundary fallback={fallback} onAgain={fetchAgain}>
      <div
        ref={box}
        className={`nm${still ? ' still' : ''}`}
        data-drawn={drawn}
        role={still ? 'img' : 'group'}
        aria-label={label}
        tabIndex={still ? undefined : 0}
        {...hand}
        onKeyDown={still ? undefined : onKeyDown}
      >
        <Suspense fallback={null}>
          <Paper stage={stage} onDrawn={onDrawn} />
        </Suspense>
        <Names stage={stage} onRound={(id) => stage.goRound(id)} />
      </div>
      {!still && <ZoomButtons stage={stage} />}
    </WebGLBoundary>
  )
}
