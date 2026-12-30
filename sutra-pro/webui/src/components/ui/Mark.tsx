import type { ReactElement, ReactNode } from 'react'
import { FACE, STILL } from '../../lib/faces'

/** The one set of marks for everything that has a state: a project, a team, a workflow, a check, a task. */
export type State = 'live' | 'wait' | 'done' | 'next' | 'ask' | 'bad' | 'split' | 'stop' | 'off'

/** What each mark says in words. */
export const SAYS: Record<State, string> = {
  live: 'at work',
  wait: 'waiting',
  done: 'done',
  next: 'not started',
  ask: 'needs you',
  bad: 'check failed',
  split: 'still to be split',
  stop: 'stopped',
  off: 'off',
}

const face = (fill: string, slant: number): ReactElement => (
  <g transform="translate(-8 -8) scale(.3333)">
    <path d={FACE.builder.d} fill={fill} stroke="var(--face-edge)" strokeWidth={2.6} />
    {[-8, 8].map((x) => (
      <path key={x} transform={`translate(${24 + x} 25) rotate(${slant})`} d="M0 -4.8V4.8" stroke="var(--face-eye)" strokeWidth={6.6} strokeLinecap="round" />
    ))}
  </g>
)
const ring = <circle r={7} fill="none" stroke="var(--idle)" strokeWidth={1.5} />
const DRAWN: Record<State, ReactElement> = {
  live: face('var(--face-builder)', STILL.work),
  // a run that goes on and has nothing at work this minute (D611): the same face, grey and upright
  wait: face('var(--idle)', 0),
  done: (
    <>
      <circle r={8} fill="var(--ok)" />
      <path d="M-3.5 0.2l2.4 2.4 4.6-4.8" fill="none" stroke="var(--bg)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  next: ring,
  ask: (
    <>
      <circle r={8} fill="var(--warn)" />
      <path d="M-2.1 -1.9a2.2 2.2 0 1 1 3.1 2c-.7.3-1 .7-1 1.4M0 4.1v.1" fill="none" stroke="var(--bg)" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  bad: (
    <>
      <circle r={8} fill="var(--bad)" />
      <path d="M0 -4v4.4M0 3.6v.1" stroke="var(--bg)" strokeWidth={1.9} strokeLinecap="round" />
    </>
  ),
  split: <circle r={7} fill="none" stroke="var(--fg2)" strokeWidth={1.3} strokeDasharray="2.4 3.1" />,
  stop: (
    <>
      {ring}
      <rect x={-2.6} y={-2.6} width={5.2} height={5.2} rx={1.2} fill="var(--muted)" />
    </>
  ),
  off: (
    <>
      {ring}
      <path d="M-3 0h6" stroke="var(--idle)" strokeWidth={1.6} strokeLinecap="round" />
    </>
  ),
}

/** A state as a mark. Beside words that say the state it is a picture only; alone it needs `label` (its name for a screen reader and on hover). */
export function Mark({ state, size = 16, label }: { state: State; size?: number; label?: string }): ReactElement {
  return (
    <svg className="k-mark" data-state={state} width={size} height={size} viewBox="-8 -8 16 16" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      {label && <title>{label}</title>}
      {DRAWN[state]}
    </svg>
  )
}

/** A mark and its words on one line. Without `children` the words are the state's own. */
export function Status({ state, size = 16, children, className = '' }: { state: State; size?: number; children?: ReactNode; className?: string }): ReactElement {
  return (
    <span className={`k-status ${className}`}>
      <Mark state={state} size={size} />
      <span className="k-ell">{children ?? SAYS[state]}</span>
    </span>
  )
}

/** The state of a whole page, at its name: a mark and a word in a thin round frame. */
export function StateBadge({ state, children }: { state: State; children: ReactNode }): ReactElement {
  return (
    <span className="k-badge">
      <Mark state={state} size={14} />
      {children}
    </span>
  )
}
