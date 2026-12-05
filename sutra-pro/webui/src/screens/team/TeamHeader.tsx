import type { ReactElement } from 'react'
import { ProgressBar } from '../../components/ui/ProgressBar'
import type { Progress } from './journey'
import type { StatusTone } from './phase'

/** The bar above the page: the project's title, where the run is in one plain sentence (with a dot: broken, waiting on you, working,
 *  finished), and how far along it is. The actions (Decide for me, Chat with Asha, Agent view, the menu) join it in a later task. */
export function TeamHeader({
  title,
  phase,
  tone,
  progress,
}: {
  title: string
  phase: string
  tone: StatusTone
  progress: Progress | null
}): ReactElement {
  return (
    <header className="team-head">
      <div className="team-head-main">
        <h1 className="team-title bric trunc" title={title}>
          {title}
        </h1>
        <p className="team-status" role="status">
          <span className={`team-dot${tone ? ` ${tone}` : ''}`} aria-hidden="true" />
          <span className="team-status-text trunc">{phase}</span>
        </p>
      </div>
      {progress && (
        <div className="team-progress">
          <ProgressBar done={progress.pct} total={100} label={progress.label} />
        </div>
      )}
    </header>
  )
}
