import type { ReactElement, ReactNode } from 'react'

/** A stand-in for screens built in later chunks. */
export function Placeholder({
  kicker,
  title,
  children,
}: {
  kicker?: string
  title: string
  children?: ReactNode
}): ReactElement {
  return (
    <div className="placeholder">
      <div className="placeholder-card">
        {kicker && <span className="kicker">{kicker}</span>}
        <h2 className="bric">{title}</h2>
        {children && <p>{children}</p>}
      </div>
    </div>
  )
}
