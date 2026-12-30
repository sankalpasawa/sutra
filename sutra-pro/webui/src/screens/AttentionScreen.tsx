import type { ReactElement } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { OpenRoom } from '../components/sandbox/OpenRoom'
import { Button, LinkButton } from '../components/ui/Button'
import { Face } from '../components/ui/Face'
import { Page } from '../components/ui/Page'
import { Failed, Nothing, Waiting } from '../components/ui/States'
import { useSaid } from '../components/ui/useSaid'
import { tellAnswered, tellStarted } from '../hooks/useAttention'
import { useNeedsAnswers } from '../hooks/useNeedsAnswers'
import { useNoticeOffer } from '../hooks/useNotifications'
import { useSandbox } from '../hooks/useSandbox'
import { useTeamList } from '../hooks/useTeamList'
import { askKey } from '../lib/routes'
import { howLong } from '../lib/when'
import { AllGoOn } from './attention/AllGoOn'
import { AskPane, Keys } from './attention/AskPane'
import { AttentionList } from './attention/AttentionList'
import { DonePane } from './attention/DonePane'
import { GonePane, MissedPane } from './attention/GonePane'
import { LimitPane, QuietPane, StoppedPane } from './attention/StoppedPane'
import { after, answered, askedBy, choices } from './attention/entries'
import type { Entry } from './attention/entries'
import { useAttentionList } from './attention/useAttentionList'
import '../styles/attention.css'

const TYPING = 'textarea, select, input, [role="dialog"], [role="menu"], [role="listbox"]'

/** Attention: everything that waits for you, one at a time. The list is at the left, the open one at the right with all there is to decide it by.
 *  What is open stays open until you leave it: one that arrives meanwhile stands in the list. When you have answered, the next one opens, and a line
 *  says what goes on now: for a minute, unless you open something else or the same project asks again. */
export function AttentionScreen(): ReactElement {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [last, setLast] = useState<{ words: string; of: string; asked: readonly string[] } | null>(null)
  const [asideOpen, setAsideOpen] = useState(false)
  const lists = useAttentionList()
  const { state, asks, cutOff, headsUp, finished, aside, reload } = lists
  const { said, say } = useSaid()
  const room = useSandbox()

  const entries = [...asks, ...cutOff, ...headsUp, ...finished, ...aside]
  const wanted = params.get('open') || null
  const first = (asks[0] ?? cutOff[0] ?? headsUp[0])?.key ?? null
  const open = entries.find((e) => e.key === (wanted ?? first)) ?? null
  const show = useCallback((key: string | null) => setParams(key ? { open: key } : {}, { replace: true }), [setParams])
  useEffect(() => {
    if (!wanted && first) show(first)
  }, [wanted, first, show])

  const pane = useRef<HTMLElement>(null)
  /** One leaves the list and the next one opens, in one step: in between, the page would say that it was settled somewhere else. */
  const leave = (key: string, others: readonly Entry[], gone: () => void): void => {
    flushSync(() => {
      show(after(key, others)?.key ?? null)
      gone()
    })
    pane.current?.focus() // the card that had the focus is gone
  }
  const { cardProps, missed } = useNeedsAnswers((item, status) => {
    setLast({ words: answered(item, status), of: askedBy(item), asked: asks.map((e) => e.key) })
    leave(askKey(item.messageId), asks, () => tellAnswered(item.messageId))
  }, reload)

  const asksAgain = last !== null && asks.some((e) => e.kind === 'ask' && askedBy(e.item) === last.of && !last.asked.includes(e.key))
  useEffect(() => {
    if (!last) return
    const over = setTimeout(() => setLast(null), 60_000)
    return () => clearTimeout(over)
  }, [last])
  const openOther = (key: string): void => {
    setLast(null)
    show(key)
    pane.current?.focus() // on the row that was pressed, Enter would open that row again and answer nothing
  }

  // the arrows walk through the list, unless they already mean something where the focus is
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
      if (!step || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || (e.target instanceof HTMLElement && e.target.closest(TYPING))) return
      const rows = asideOpen ? entries : entries.slice(0, entries.length - aside.length)
      const to = rows[(open ? rows.indexOf(open) : -1) + step]
      if (!to) return
      e.preventDefault()
      openOther(to.key)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const data = state.status === 'ready' ? state.data : null
  const offer = useNoticeOffer(asks.length + cutOff.length + headsUp.length > 0)
  const oldest = Math.max(0, ...asks.map((e) => (e.kind === 'ask' ? (e.item.waitingS ?? 0) : 0)), ...cutOff.map((e) => (e.kind === 'stopped' ? e.row.sinceS : 0))) + lists.elapsedMs / 1000
  const atWork = useTeamList().teams.filter((t) => t.tone === 'making').length

  const opened = (e: Entry): ReactElement => {
    switch (e.kind) {
      case 'ask': {
        const next = after(e.key, asks)
        return <AskPane item={e.item} card={cardProps(e.item)} onLater={next ? () => openOther(next.key) : undefined} />
      }
      case 'limit':
        return <LimitPane news={e.news} onGoOn={lists.rereadLimits} />
      case 'quiet':
        return <QuietPane row={e.row} elapsedMs={lists.elapsedMs} />
      case 'stopped':
        return (
          <StoppedPane
            row={e.row}
            aside={aside.includes(e)}
            onStarted={(words) => {
              say(words)
              leave(e.key, [...asks, ...cutOff, ...headsUp], () => tellStarted(e.row.taskId))
            }}
            onLetBe={(on) => {
              lists.setLetBe(e.row.taskId, on)
              if (on) show(after(e.key, [...asks, ...cutOff, ...headsUp])?.key ?? null)
            }}
          />
        )
      case 'finished':
        return (
          <DonePane
            done={e.done}
            onStarted={(words) => {
              say(words)
              reload()
            }}
          />
        )
    }
  }

  const onNext = first ? (): void => openOther(first) : undefined
  const settled = wanted !== null && !open && (missed && askKey(missed.messageId) === wanted ? <MissedPane item={missed} onNext={onNext} /> : <GonePane of={wanted} complete={lists.complete} onNext={onNext} />)
  const n = asks.length + cutOff.length, waits = cutOff.flatMap((e) => (e.kind === 'stopped' ? [e.row] : []))
  const calm = (
    <Nothing title="All clear" text="Questions, approvals and problems land here, from every project." sign={<Face kind="identity" size={56} state="wait" move="thread" />}>
      <LinkButton to="/" icon="plus">
        New
      </LinkButton>
    </Nothing>
  )
  return (
    <Page
      label="Attention"
      title="Attention"
      flush
      fixed
      actions={
        <>
          {waits.length > 1 && <AllGoOn rows={waits} onStarted={tellStarted} onSaid={say} />}
          <Button look="ghost" icon="bell" title="What you hear about, and when" onClick={() => navigate('/settings?group=notices')}>
            Notices
          </Button>
        </>
      }
      h1={!data ? 'What needs you' : n === 0 ? 'Nothing needs you.' : asks.length === 0 ? `${n === 1 ? '1 project waits' : `${n} projects wait`} for your answer.` : n === 1 ? '1 thing needs you.' : `${n} things need you.`}
      sub={
        !data
          ? undefined
          : last && !asksAgain
            ? last.words
            : asks.length === 0 && n > 0
              ? `The app was closed before you answered. ${n === 1 ? 'It asks' : 'They ask'} again as soon as ${n === 1 ? 'it goes' : 'they go'} on.`
              : n > 0
                ? `${n === 1 ? 'It' : 'The oldest'} has waited ${howLong(oldest)}.${atWork > 0 ? ` Work that does not depend on ${n === 1 ? 'it' : 'them'} goes on.` : ''}`
                : atWork > 0
                  ? `${atWork === 1 ? 'One team is' : `${atWork} teams are`} at work. You hear from them here.`
                  : 'No team is at work. What they ask you stands here.'
      }
    >
      {said}
      <OpenRoom room={room} />
      {state.status === 'loading' ? (
        <div className="at-alone">
          <Waiting label="Loading what needs you" />
        </div>
      ) : state.status === 'error' ? (
        <div className="at-alone">
          <Failed title="What needs you could not be read" error={state.error} onRetry={reload} />
        </div>
      ) : entries.length === 0 ? (
        <div className="at-alone">{settled || calm}</div>
      ) : (
        <div className="at">
          <AttentionList lists={lists} open={open?.key} onOpen={openOther} asideOpen={asideOpen} onAside={setAsideOpen} offer={offer} />
          <section className="at-pane" aria-label="The open one" ref={pane} tabIndex={-1}>
            <div className="at-one" key={open?.key ?? wanted}>
              {open ? opened(open) : settled || calm}
            </div>
            <Keys options={open?.kind === 'ask' ? choices(open.item) : null} />
          </section>
        </div>
      )}
    </Page>
  )
}
