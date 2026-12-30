import type { ReactElement } from 'react'
import { Button } from '../../components/ui/Button'
import { Disclosure } from '../../components/ui/Disclosure'
import { Mark } from '../../components/ui/Mark'
import { Pager } from '../../components/ui/Pager'
import { GroupHead, ListRow } from '../../components/ui/lists'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { day, howLong } from '../../lib/when'
import { askLine, askedBy, whyStopped } from './entries'
import type { Entry } from './entries'
import type { AttentionList as Lists } from './useAttentionList'

/** Finished work on one page of its group. */
const FINISHED_PAGE = 8

/** Everything that stands on Attention, one line each; the open one is marked. */
export function AttentionList({ lists, open, onOpen, offer }: { lists: Lists; open: string | undefined; onOpen: (key: string) => void; offer: { enable: () => void; decline: () => void } | null }): ReactElement {
  const { asks, headsUp, finished, aside, elapsedMs } = lists
  const paged = usePagedList({ total: finished.length, defaultSize: FINISHED_PAGE, mode: 'state' })
  const line = (e: Entry): ReactElement => <Line key={e.key} entry={e} on={e.key === open} elapsedMs={elapsedMs} onOpen={() => onOpen(e.key)} />
  return (
    <nav className="at-list" aria-label="What is on Attention">
      {asks.length > 0 && <GroupHead n={asks.length}>Needs you</GroupHead>}
      {asks.map(line)}
      {headsUp.length > 0 && <GroupHead n={headsUp.length}>Heads up</GroupHead>}
      {headsUp.map(line)}
      {finished.length > 0 && <GroupHead n={finished.length}>Finished lately</GroupHead>}
      {pageSlice(finished, paged).map(line)}
      {paged.pages > 1 && (
        <div className="at-pager">
          <Pager list={paged} label="Finished work" />
        </div>
      )}
      {aside.length > 0 && (
        <div className="at-aside">
          <Disclosure title="Put aside" meta={aside.length}>
            <p className="k-t13 k-m">You let them be. Nothing works on them any more.</p>
            {aside.map(line)}
          </Disclosure>
        </div>
      )}
      {offer && (
        <div className="at-offer" role="region" aria-label="Notices on the desktop">
          <p className="k-t13 k-m">A notice on the desktop can say when a team needs you, also while Sutra Pro is behind other windows.</p>
          <span className="k-row">
            <Button small onClick={offer.enable}>
              Turn on notices
            </Button>
            <Button small look="ghost" onClick={offer.decline}>
              No thanks
            </Button>
          </span>
        </div>
      )}
    </nav>
  )
}

function Line({ entry: e, on, elapsedMs, onOpen }: { entry: Entry; on: boolean; elapsedMs: number; onOpen: () => void }): ReactElement {
  const since = (s: number | null): string => (s === null ? '' : howLong(s + elapsedMs / 1000))
  switch (e.kind) {
    case 'ask':
      return <ListRow on={on} onOpen={onOpen} sign={<Mark state="ask" label="needs you" />} head={askLine(e.item)} title={askLine(e.item)} sub={askedBy(e.item)} end={since(e.item.waitingS)} />
    case 'limit':
      return <ListRow on={on} onOpen={onOpen} sign={<Mark state={e.holding ? 'stop' : 'wait'} />} head={e.holding ? 'New runs wait for a limit' : 'A limit is near'} sub="Usage and limits" />
    case 'stopped':
      return <ListRow on={on} onOpen={onOpen} sign={<Mark state="stop" label="stopped" />} head={whyStopped(e.row)} sub={e.row.deptName || 'A project'} end={day(e.row.at)} />
    case 'quiet':
      return <ListRow on={on} onOpen={onOpen} sign={<Mark state="wait" label="waiting" />} head="It has gone quiet" sub={e.row.deptName || 'A project'} end={since(e.row.sinceS)} />
    case 'finished':
      return <ListRow on={on} onOpen={onOpen} sign={<Mark state="done" label="done" />} head={e.done.title} title={e.done.title} sub={`${e.done.deptName}${e.done.withOpen ? ', has open points' : ''}`} end={day(e.done.at)} />
  }
}
