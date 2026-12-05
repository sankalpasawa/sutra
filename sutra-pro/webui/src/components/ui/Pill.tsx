import type { ReactElement, ReactNode } from 'react'

export type PillTone = 'done' | 'working' | 'building' | 'waiting' | 'passed' | 'neutral' | 'blue' | 'amber'

/** A small status pill (agent state, doc check, project status). */
export function Pill({
  tone = 'neutral',
  dot = false,
  children,
}: {
  tone?: PillTone
  dot?: boolean
  children: ReactNode
}): ReactElement {
  return (
    <span className={`pill pill-${tone}`}>
      {dot && <span className="pill-dot" />}
      {children}
    </span>
  )
}
