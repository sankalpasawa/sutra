import type { ReactElement } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { NeedsYouItem } from '../api/attention'
import { cardOptions } from '../api/attention'
import { fetchNotifyPrefs } from '../api/notify'
import { Button, LinkButton } from '../components/ui/Button'
import { Face } from '../components/ui/Face'
import { Page } from '../components/ui/Page'
import { Failed, Nothing, Waiting } from '../components/ui/States'
import { useSaid } from '../components/ui/useSaid'
import { useNeedsAnswers } from '../hooks/useNeedsAnswers'
import { useNotifications } from '../hooks/useNotifications'
import type { NotifyPrefs } from '../hooks/useNotifications'
import { useTeamList } from '../hooks/useTeamList'
import { howLong } from '../lib/when'
import { AskPane, Keys } from './attention/AskPane'
import { AttentionList } from './attention/AttentionList'
import { DonePane } from './attention/DonePane'
import { LimitPane, QuietPane, StoppedPane } from './attention/StoppedPane'
import { after, askKey, askedBy, taskKey } from './attention/entries'
import type { Entry } from './attention/entries'
import { useAttentionList } from './attention/useAttentionList'
import '../styles/attention.css'

const TYPING = 'textarea, select, input, [role="dialog"], [role="menu"], [role="listbox"]'

/** Attention: everything that waits for you, one at a time. The list is at the left, the open one at the right with all there is to decide it by.
 *  When you have answered, the next one opens, and a line says what goes on now. */
export function AttentionScreen(): ReactElement {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [answered, setAnswered] = useState<ReadonlySet<number>>(new Set())
  const [last, setLast] = useState('')
  const lists = useAttentionList(answered)
  const { state, asks, headsUp, finished, aside, reload } = lists
  const { said, say } = useSaid()

  const entries = [...asks, ...headsUp, ...finished, ...aside]
  const wanted = params.get('open')
  const open = entries.find((e) => e.key === wanted) ?? asks[0] ?? headsUp[0] ?? null
  const show = useCallback((key: string | null) => setParams(key ? { open: key } : {}, { replace: true }), [setParams])

  const taken = (item: NeedsYouItem): void => {
    const next = after(askKey(item.messageId), asks)
    setAnswered((was) => new Set([...was, item.messageId]))
    setLast(askedBy(item))
    show(next?.key ?? null)
    pane.current?.focus() // the card that had the focus is gone
    reload()
  }
  const pane = useRef<HTMLElement>(null)
  const { cardProps } = useNeedsAnswers(taken)

  // the arrows walk through the list, unless they already mean something where the focus is
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
      if (!step || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || (e.target instanceof HTMLElement && e.target.closest(TYPING))) return
      const to = entries[(open ? entries.indexOf(open) : -1) + step]
      if (!to) return
      e.preventDefault()
      show(to.key)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const data = state.status === 'ready' ? state.data : null
  const offer = useDesktopNotices(data?.needs ?? NONE, data?.heads ?? NONE, lists.letBe, show)
  const oldest = Math.max(0, ...asks.map((e) => (e.kind === 'ask' ? (e.item.waitingS ?? 0) : 0))) + lists.elapsedMs / 1000
  const atWork = useTeamList().teams.filter((t) => t.tone === 'making').length

  const started = (words: string): void => {
    say(words)
    reload()
  }
  const opened = (e: Entry): ReactElement => {
    switch (e.kind) {
      case 'ask': {
        const next = after(e.key, asks)
        return <AskPane item={e.item} card={cardProps(e.item)} onLater={next ? () => show(next.key) : undefined} />
      }
      case 'limit':
        return <LimitPane line={e.line} holding={e.holding} onGoOn={lists.rereadLimits} />
      case 'quiet':
        return <QuietPane row={e.row} elapsedMs={lists.elapsedMs} />
      case 'stopped':
        return (
          <StoppedPane
            row={e.row}
            aside={aside.includes(e)}
            onStarted={started}
            onLetBe={(on) => {
              lists.setLetBe(e.row.taskId, on)
              if (on) show(after(e.key, [...asks, ...headsUp])?.key ?? null)
            }}
          />
        )
      case 'finished':
        return <DonePane done={e.done} onStarted={started} />
    }
  }

  const n = asks.length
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
        <Button look="ghost" icon="bell" title="What you hear about, and when" onClick={() => navigate('/settings?group=notices')}>
          Notices
        </Button>
      }
      h1={!data ? 'What needs you' : n === 0 ? 'Nothing needs you.' : n === 1 ? '1 thing needs you.' : `${n} things need you.`}
      sub={
        !data
          ? undefined
          : last
            ? `Your answer is with the team. ${last} goes on.`
            : n > 0
              ? `${n === 1 ? 'It' : 'The oldest'} has waited ${howLong(oldest)}. Everything else goes on.`
              : atWork > 0
                ? `${atWork === 1 ? 'One team is' : `${atWork} teams are`} at work. You hear from them here.`
                : 'No team is at work. What they ask you stands here.'
      }
    >
      {said}
      {state.status === 'loading' ? (
        <div className="at-alone">
          <Waiting label="Loading what needs you" />
        </div>
      ) : state.status === 'error' ? (
        <div className="at-alone">
          <Failed title="What needs you could not be read" text="Sutra Pro did not answer. Nothing is lost." onRetry={reload} />
        </div>
      ) : entries.length === 0 ? (
        <div className="at-alone">{calm}</div>
      ) : (
        <div className="at">
          <AttentionList lists={lists} open={open?.key} onOpen={show} offer={offer} />
          <section className="at-pane" aria-label="The open one" ref={pane} tabIndex={-1}>
            <div className="at-one" key={open?.key}>
              {open ? opened(open) : calm}
            </div>
            <Keys options={open?.kind === 'ask' ? cardOptions(open.item).length : null} />
          </section>
        </div>
      )}
    </Page>
  )
}

const NONE: never[] = []

/** The number in the title of the window and the notices on the desktop, while this page is there. A notice opens its line in the list. The offer to
 *  turn them on stands until you press one of its two buttons. */
function useDesktopNotices(...[needs, heads, letBe, show]: [Parameters<typeof useNotifications>[0], Parameters<typeof useNotifications>[1], ReadonlySet<string>, (key: string) => void]): { enable: () => void; decline: () => void } | null {
  const [prefs, setPrefs] = useState<NotifyPrefs>({ quiet: null, nudges: null })
  useEffect(() => {
    let alive = true
    fetchNotifyPrefs().then(
      (p) => alive && setPrefs(p),
      () => undefined, // unknown: nothing is announced that a quiet hour could forbid
    )
    return () => {
      alive = false
    }
  }, [])
  const { shouldOffer, enable, decline } = useNotifications(needs, heads, letBe, prefs, (ref) => show(ref.taskId ? taskKey(ref.taskId) : askKey(ref.messageId ?? 0)))
  return shouldOffer ? { enable, decline } : null
}
