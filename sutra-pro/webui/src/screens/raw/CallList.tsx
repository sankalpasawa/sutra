import { useRef } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Pager } from '../../components/ui/Pager'
import { Wf } from '../../components/ui/lists'
import type { CallListResult, LiveAgent } from '../../api/rawchat'
import type { PagedList } from '../../hooks/usePagedList'
import { plainMessage } from '../../lib/addressed'
import { CallerSign } from './CallerSign'
import type { Names } from './useNames'
import type { Pick } from './useRawChat'
import { callerOf, figures, headOf, shortClock } from './words'

/** The calls of a run, the newest first, under the agents that write now. While the whole session of an agent is shown, all its calls stand out (`session`). */
export function CallList({ list, writing, pager, names, pick, session, onOpen, note }: { list: CallListResult; writing: readonly LiveAgent[]; pager: PagedList; names: Names; pick: Pick; session: string | null; onOpen: (pick: Pick) => void; note?: ReactNode }): ReactElement {
  const top = useRef<HTMLHeadingElement>(null)
  const row = (fn: string, key: string, on: boolean, next: Pick, head: string, at: ReactNode, end: ReactNode): ReactElement => {
    const who = callerOf(fn, names)
    return (
      <button key={key} type="button" className={`k-li rc-row${on ? ' on' : ''}`} aria-pressed={on} title={head} onClick={() => onOpen(next)}>
        <CallerSign who={who} size={24} live={next !== null && 'live' in next} />
        <span className="k-gr k-col">
          <span className="k-row">
            <span className="k-b5 k-gr k-ell">{head}</span>
            <span className="k-num k-t12 k-m">{at}</span>
          </span>
          <span className="k-row k-t12 k-m">
            <span className="k-gr k-ell">
              {who.name}
              {who.tag && ', '}
              {who.tag && <Wf tag={who.tag} name={who.flow} />}
            </span>
            <span className="k-num">{end}</span>
          </span>
        </span>
      </button>
    )
  }
  return (
    <nav className="rc-list" aria-label="The calls">
      <div className="rc-rows">
        <h2 ref={top} className="sr-only" tabIndex={-1}>
          The calls
        </h2>
        {note}
        {pager.page === 1 &&
          writing.map((a) => row(a.name, `live:${a.name}`, session === a.name || (pick !== null && 'live' in pick && pick.live === a.name), { live: a.name }, plainMessage(a.text.trim().split('\n').pop() ?? '', names.flows) || 'It begins to write', 'now', a.tool && `uses ${a.tool}`))}
        {list.calls.map((c) => row(c.fn, c.key, session === c.fn || (pick !== null && 'call' in pick && pick.call === c.key), { call: c.key }, headOf(c, names), <time>{shortClock(c.t)}</time>, figures(c)))}
      </div>
      {pager.pages > 1 && (
        <div className="rc-pages">
          <Pager list={pager} label="Call" headingRef={top} />
        </div>
      )}
    </nav>
  )
}
