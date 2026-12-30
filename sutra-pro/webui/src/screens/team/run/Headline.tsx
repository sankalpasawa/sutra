import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Icon } from '../../../components/ui/Icon'
import { moneyCell, moneyLimit } from '../../../lib/money'
import { howLong, soFar } from '../../../lib/when'
import type { TeamState } from '../../../api/teamRun'
import { several } from '../../../lib/words'
import type { Standing } from './standing'

const STEPS = ['Your idea', 'Plan', 'Build', 'Check', 'Ready']

interface Props {
  standing: Standing
  words: { h1: string; sub: string } | null
  usd: TeamState['usd']
  /** Seconds; null while nobody knows. */
  worked: number | null
  /** The run goes on from an earlier one: time and money are its own. */
  since?: boolean
}
/** The one sentence of the page, what backs it, how long and how much so far, and the five steps of a run. Its height never changes, so nothing under it jumps. */
export function Headline({ standing, words, usd, worked, since = false }: Props): ReactElement {
  const { h1, sub } = words ?? standing
  const last = useRef(standing)
  const [news, setNews] = useState('')
  useEffect(() => {
    const { kind, h1: said } = last.current
    if (kind === standing.kind && said === standing.h1) return
    last.current = standing
    // another step of the same work: what was said no longer holds, and an emptied line is not read out
    setNews(kind === standing.kind && kind === 'working' ? '' : standing.h1)
  }, [standing])
  const of = since ? ' since it went on' : ''
  return (
    <div className="run-hl">
      <div className="run-hl-top">
        <div className="k-gr">
          <h1 tabIndex={-1} title={h1}>
            {h1}
          </h1>
          <p>{sub || '\u00a0'}</p>
          {/* a screen reader hears that it asks you something, is ready or broke off, and not every step of a builder */}
          <span className="sr-only" role="status">
            {news}
          </span>
        </div>
        <div className="k-meta">
          {worked !== null && (
            <span title={`How long the team worked${of}, without the times it waited for you`}>
              <Icon name="clock" size={14} />
              <span className="k-num">{(standing.kind === 'working' ? soFar : howLong)(worked)}</span>
            </span>
          )}
          {usd && (
            <span title={`What the model calls cost${of}, and what they may cost${usd.unpriced ? `. ${several(usd.unpriced, 'call')} came without a price, so it can be more` : ''}`}>
              <Icon name="coin" size={14} />
              <span className="k-num">
                {moneyCell(usd.used)}
                {!!usd.unpriced && ' or more'}
                {usd.limit !== null && ` of ${moneyLimit(usd.limit)}`}
              </span>
            </span>
          )}
          {since && (worked !== null || usd) && <span className="run-since">since it went on</span>}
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
