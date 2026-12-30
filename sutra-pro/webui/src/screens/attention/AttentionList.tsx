import { useEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import { Button } from '../../components/ui/Button'
import { Disclosure } from '../../components/ui/Disclosure'
import { Mark } from '../../components/ui/Mark'
import { Pager } from '../../components/ui/Pager'
import { GroupHead, ListRow } from '../../components/ui/lists'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { askedBefore } from '../../api/attention'
import { day, howLong } from '../../lib/when'
import { askLine, askedBy, whyStopped } from './entries'
import type { Entry } from './entries'
import type { AttentionList as Lists } from './useAttentionList'
import { useWhose } from './useWhose'

/** Finished work on one page of its group. */
const FINISHED_PAGE = 8

interface Props {
  lists: Lists
  open: string | undefined
  onOpen: (key: string) => void
  /** The group of what was put aside is open. */
  asideOpen: boolean
  onAside: (open: boolean) => void
  offer: { enable: () => void; decline: () => void } | null
}

/** Everything that stands on Attention, one line each; the open one is marked, and its page, its group and its line come into view. */
export function AttentionList({ lists, open, onOpen, asideOpen, onAside, offer }: Props): ReactElement {
  const { asks, cutOff, headsUp, finished, aside, elapsedMs } = lists
  const paged = usePagedList({ total: finished.length, defaultSize: FINISHED_PAGE, mode: 'state' })
  const list = useRef<HTMLElement>(null)
  const at = finished.findIndex((e) => e.key === open)
  useEffect(() => {
    if (at >= 0) paged.setPage(Math.floor(at / FINISHED_PAGE) + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another one opens: new work above it, or a page turned by hand, moves nothing
  }, [open, at >= 0])
  useEffect(() => {
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [open, paged.page, asideOpen])
  const line = (e: Entry): ReactElement => <Line key={e.key} entry={e} on={e.key === open} elapsedMs={elapsedMs} onOpen={() => onOpen(e.key)} />
  return (
    <nav ref={list} className="at-list" aria-label="What is on Attention">
      {asks.length + cutOff.length > 0 && <GroupHead n={asks.length + cutOff.length}>Needs you</GroupHead>}
      {asks.map(line)}
      {cutOff.map(line)}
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
          <Disclosure title="Put aside" meta={aside.length} open={asideOpen} onOpenChange={onAside} reveal={aside.some((e) => e.key === open)}>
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
  const whose = useWhose()
  const since = (s: number | null): string => (s === null ? '' : howLong(s + elapsedMs / 1000))
  switch (e.kind) {
    case 'ask':
      return <ListRow on={on} onOpen={onOpen} sign={<Mark state="ask" label="needs you" />} head={askLine(e.item)} title={askLine(e.item)} sub={e.item.kind === 'question' ? whose(e.item, true) : askedBy(e.item)} end={since(e.item.waitingS)} />
    case 'limit':
      return <ListRow on={on} onOpen={onOpen} sign={<Mark state={e.news.waits ? 'stop' : 'wait'} />} head={e.news.head.replace(/\.$/, '')} title={e.news.head} sub="Usage and limits" />
    case 'stopped':
      return <ListRow on={on} onOpen={onOpen} sign={<Mark state="stop" label="stopped" />} head={askedBefore(e.row) ? askLine({ text: e.row.asked }) : whyStopped(e.row)} sub={whose(e.row)} end={day(e.row.at)} />
    case 'quiet':
      return <ListRow on={on} onOpen={onOpen} sign={<Mark state="wait" label="waiting" />} head="It has gone quiet" sub={whose(e.row, true)} end={since(e.row.sinceS)} />
    case 'finished':
      return <ListRow on={on} onOpen={onOpen} sign={<Mark state="done" label="done" />} head={e.done.title} title={e.done.title} sub={`${whose(e.done)}${e.done.withOpen ? ', has open points' : ''}`} end={day(e.done.at)} />
  }
}
