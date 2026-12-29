import type { ReactElement } from 'react'
import { Icon } from '../../../components/ui/Icon'
import { howLong } from '../../../lib/when'
import type { ChatRow, TeamState } from '../../../api/teamRun'
import { lastMoment } from './events'
import { beganAt } from './hands'
import type { Standing } from './standing'

const STEPS = ['Your idea', 'Plan', 'Build', 'Check', 'Ready']

/** The one sentence of the page, what backs it, how long and how much so far, and the five steps of a run. Its height never changes, so nothing under it jumps. */
export function Headline({ standing, words, state, chat, now }: { standing: Standing; words: { h1: string; sub: string } | null; state: TeamState; chat: readonly ChatRow[]; now: number }): ReactElement {
  const { h1, sub } = words ?? standing
  const began = beganAt(state.runId)
  const end = standing.kind === 'working' ? now : lastMoment(state, chat)
  const usd = state.usd
  return (
    <div className="run-hl">
      <div className="run-hl-top">
        <div className="k-gr">
          <h1 tabIndex={-1} title={h1}>
            {h1}
          </h1>
          <p>{sub || ' '}</p>
        </div>
        <div className="k-meta">
          {began !== null && end !== null && (
            <span title="From your request until now, or until it ended">
              <Icon name="clock" size={14} />
              <span className="k-num">{howLong(Math.max(0, end - began))}</span>
            </span>
          )}
          {usd && (
            <span title="What the model calls cost, and what they may cost">
              <Icon name="coin" size={14} />
              <span className="k-num">
                ${usd.used.toFixed(2)}
                {usd.limit !== null && ` of $${Number.isInteger(usd.limit) ? usd.limit : usd.limit.toFixed(2)}`}
              </span>
            </span>
          )}
        </div>
      </div>
      <ol className="run-steps" aria-label="How far the run is">
        {STEPS.map((s, i) => {
          const at = i < standing.step ? 'done' : i === standing.step ? 'now' : 'todo'
          return (
            <li key={s} data-at={at} aria-current={at === 'now' ? 'step' : undefined}>
              {at === 'done' ? <Icon name="check" size={14} /> : <i className="run-dot" />}
              {s}
              {at === 'done' && <span className="sr-only">, done</span>}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
