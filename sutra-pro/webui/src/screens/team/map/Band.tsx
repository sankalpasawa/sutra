import type { ReactElement } from 'react'
import type { MapNode } from '../../../api/runMap'
import { Face } from '../../../components/ui/Face'
import { Icon } from '../../../components/ui/Icon'
import { JOB, JOBS } from '../../../lib/faces'
import type { AgentKey } from '../../../api/types'
import type { Frame } from './frame'

export interface BandProps {
  frame: Frame
  nodes: readonly MapNode[]
  /** Who is at work now. */
  busy: ReadonlySet<string>
  /** A question of the Chief of Staff waits for you. */
  asks: boolean
  /** The work is being planned: what you asked for goes from the Chief of Staff to the Planner. */
  plan: boolean
  onYou: () => void
  onJob: (job: AgentKey) => void
}

/** You and the five functions, over the circles they look after. A face says by its eyes whether it works, waits or rests; its name and what it did
 *  last come with the pointer or the keys, and the name of the one at work always stands beside it. */
export function Band({ frame, nodes, busy, asks, plan, onYou, onJob }: BandProps): ReactElement {
  const { you, band, faces } = frame
  const from = faces[0]!, to = faces[1]!
  return (
    <div className="rm-band" role="group" aria-label="You and the five functions">
      <span className="rm-bar" style={{ left: band.left, right: band.right }} />
      {/* from one face to the next, with 5 px free before each */}
      {faces.map((x, i) => {
        const before = i === 0 ? you : faces[i - 1]!
        return <span key={x} className="rm-wire" style={{ left: before + 18, width: x - before - 36 }} />
      })}
      {plan && <span className="rm-flow" style={{ left: from + 18, width: to - from - 36 }} />}
      <button type="button" className="rm-you" data-on={asks ? 'asks' : undefined} style={{ left: you }} onClick={onYou} aria-label={asks ? 'You: a question waits for your answer' : 'You: the chat with the Chief of Staff'} title={asks ? 'A question waits for your answer' : 'You'}>
        <i>
          <Icon name="user" size={14} />
        </i>
        {asks && <span className="n">You</span>}
      </button>
      {JOBS.map((job, i) => {
        const node = nodes.find((n) => n.id === `fn:${job}`), work = busy.has(job), wait = job === 'identity' && asks
        const does = wait ? 'waits for your answer' : (node?.detail ?? '')
        return (
          <button
            key={job}
            type="button"
            className="rm-job"
            data-on={wait ? 'asks' : work ? 'busy' : undefined}
            style={{ left: faces[i] }}
            aria-label={[`${JOB[job]}${work ? ', at work' : ''}`, does].filter(Boolean).join(': ')}
            title={[JOB[job], does].filter(Boolean).join(': ')}
            onClick={() => onJob(job)}
          >
            <Face kind={job} size={26} state={work ? 'work' : wait ? 'wait' : 'idle'} title="" />
            <span className="n">{JOB[job]}</span>
          </button>
        )
      })}
    </div>
  )
}
