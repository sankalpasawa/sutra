import type { ReactElement } from 'react'

/** A thin parts-done progress bar with a label like "7 of 11 parts". */
export function ProgressBar({
  done,
  total,
  label,
}: {
  done: number
  total: number
  label?: string
}): ReactElement {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0
  return (
    <div className="progress" title={`${done} of ${total}`}>
      <div className="progress-track" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total}>
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
      {label !== undefined && <span className="progress-label">{label}</span>}
    </div>
  )
}
