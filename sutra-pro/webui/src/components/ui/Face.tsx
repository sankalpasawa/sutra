import { useEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import { FACE, JOB, ROUND, STILL, pose } from '../../lib/faces'
import type { FaceKind, Move, Pose } from '../../lib/faces'
import { useMotion } from '../../lib/theme'
import '../../styles/face.css'

export type FaceState = 'idle' | 'work' | 'wait'

/** Faces of this size and smaller stand still: they sit beside words. */
export const STILL_UP_TO = 24

const px = (v: number): string => `${Math.round(v * 100) / 100}px`
const eye = (side: 'left' | 'right') => (p: Pose): string => `translate(0, ${px(p[side] * 1.9)}) rotate(${p.angle.toFixed(1)}deg) scale(1, ${(p.open * (1 - p[side] * 0.37)).toFixed(3)})`
/** The parts of a face that move, and how a pose is written for each. */
const PARTS: Record<string, (p: Pose) => string> = {
  head: (p) => `translate(0, ${px(p.drop)}) rotate(${p.tilt.toFixed(2)}deg)`,
  gaze: (p) => `translate(${px(p.x)}, ${px(p.y)})`,
  left: eye('left'),
  right: eye('right'),
  thread: (p) => `translate(${px(p.thread)}, 0)`,
}
const STEP = 30
const made = new Map<string, Keyframe[]>()
function frames(part: string, move: Move, working: boolean): Keyframe[] {
  const key = `${part} ${move} ${working}`
  let list = made.get(key)
  if (!list) {
    list = Array.from({ length: ROUND / STEP + 1 }, (_, i) => ({ transform: PARTS[part](pose(move, (i * STEP) % ROUND, working)) }))
    made.set(key, list)
  }
  return list
}

/** The face of a function or of a builder. It says who, and by its eyes what they do: upright when idle, slanted at work, round and looking
 *  aside while they wait for you. `move` sets a face over 24 px in motion while it works or waits; whoever is shown twice on a page moves in
 *  one place only, so the caller decides. `no` is a builder's number. The face is a picture beside words that name it: it is hidden from a
 *  screen reader, and its name is on hover. */
export function Face({ kind, size = 24, state = 'idle', move, no, title }: { kind: FaceKind; size?: number; state?: FaceState; move?: Move; no?: number; title?: string }): ReactElement {
  const svg = useRef<SVGSVGElement>(null)
  const lively = useMotion() === 'all'
  const moving = lively && move !== undefined && state !== 'idle' && size > STILL_UP_TO
  useEffect(() => {
    if (!moving || !svg.current) return
    const running: Animation[] = []
    for (const el of svg.current.querySelectorAll<SVGGElement>('[data-part]')) {
      if (typeof el.animate !== 'function') return // jsdom has no animations
      running.push(el.animate(frames(el.dataset.part ?? 'head', move, state === 'work'), { duration: ROUND, iterations: Infinity, delay: -((no ?? 0) * 700) % ROUND }))
    }
    return () => running.forEach((a) => a.cancel())
  }, [moving, move, state, no])

  const { d, eyes } = FACE[kind]
  const small = size <= STILL_UP_TO
  const apart = move ? 7.35 : 8
  // a large face has room around it for its movement, and under it for the thread
  const box = move ? Math.round((size * 64) / 48) : size
  const slant = !moving && state === 'work' ? `rotate(${STILL.work})` : undefined
  const one = (side: 'left' | 'right'): ReactElement => (
    <g transform={`translate(${side === 'left' ? -apart : apart} 0)`}>
      <g data-part={side} transform={slant}>
        {state === 'wait' ? <circle r={small ? 3.65 : 3} className="face-eye" /> : <path d="M0 -4.8V4.8" className="face-stitch" strokeWidth={small ? 6.6 : 5.25} />}
      </g>
    </g>
  )
  return (
    <span className={`face${state === 'wait' && kind !== 'builder' ? ' aside' : ''}`} style={{ width: box, height: box }} title={title ?? (kind === 'builder' ? `Builder${no ? ` ${no}` : ''}` : JOB[kind])} aria-hidden="true">
      <svg ref={svg} width={box} height={box} viewBox={move ? '-8 -5 64 64' : '0 0 48 48'}>
        <g data-part="head" className="face-head">
          <path d={d} fill={`var(--face-${kind})`} className={kind === 'builder' ? 'face-edge' : undefined} />
          <g transform={`translate(24 ${eyes})`}>
            <g data-part="gaze" transform={!moving && state === 'wait' ? `translate(${STILL.wait} 0)` : undefined}>
              {one('left')}
              {one('right')}
            </g>
          </g>
        </g>
        {move === 'thread' && (
          <g transform={`translate(24 ${kind === 'audit' ? 47 : 54})`}>
            <g data-part="thread" fill={`var(--face-${kind})`}>
              {state === 'work' ? (
                <rect x={-6} y={-1.15} width={12} height={2.3} rx={1.15} />
              ) : (
                <>
                  <rect x={-6} y={-1.15} width={4.5} height={2.3} rx={1.15} />
                  <rect x={1.5} y={-1.15} width={4.5} height={2.3} rx={1.15} />
                </>
              )}
            </g>
          </g>
        )}
      </svg>
      {kind === 'builder' && no !== undefined && <span className="face-no">{no}</span>}
    </span>
  )
}
