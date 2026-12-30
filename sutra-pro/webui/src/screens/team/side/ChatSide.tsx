import { useEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchChats } from '../../../api/chat'
import type { ChatSessionOut, ThreadMessage } from '../../../api/chat'
import { NeedsQuestion } from '../../../components/ask/NeedsQuestion'
import type { DraftSeed } from '../../../components/chat/Composer'
import { LiveChat } from '../../../components/chat/LiveChat'
import { Button } from '../../../components/ui/Button'
import { Mark } from '../../../components/ui/Mark'
import type { MenuEntry } from '../../../components/ui/Menu'
import { useNeedsAnswers } from '../../../hooks/useNeedsAnswers'
import { JOB } from '../../../lib/faces'
import { teamRoute } from '../../../lib/routes'
import { day } from '../../../lib/when'
import { Link } from 'react-router-dom'
import { useRun } from '../RunContext'
import { chatPlaceholder, isAsking, isRunning } from '../phase'
import { beganAt, dater } from '../run/hands'
import { DecideSwitch } from './DecideSwitch'
import { chatStatus } from './chatStatus'

const EARLIER = 12

/** The chat of a project, at the right of its page: with the Chief of Staff, on the project's own chat. The open question stands at its foot, in the
 *  place of the message box, until it is answered or put off with Later. A saved run shows what was said in it, and takes no words. */
export function ChatSide({ seed, folded, onFold }: { seed: DraftSeed | null; folded: boolean; onFold: (folded: boolean) => void }): ReactElement {
  const { deptId, dept, run, state, chat, asks, archived, map, hands, expect } = useRun()
  const sessionId = typeof dept.session_id === 'string' && dept.session_id ? dept.session_id : undefined
  const again = (): void => {
    asks.reload()
    expect()
  }
  const answers = useNeedsAnswers(again)
  const [later, setLater] = useState<ReadonlySet<number>>(new Set())
  const [old, setOld] = useState<ChatSessionOut | null>(null)
  const earlier = useEarlierChats(run ? undefined : deptId, sessionId)

  const frozen = archived || run !== undefined
  const open = frozen ? [] : asks.items
  const now = open.find((i) => !later.has(i.messageId))
  const { words, face } = chatStatus(state, chat, open)
  const card = now && answers.cardProps(now)
  const numbers = useMemo(() => Object.fromEntries([...hands].map(([id, h]) => [id, h.builder])), [hands])
  const flows = useMemo(() => Object.fromEntries((map?.workflows ?? []).map((w) => [w.id, w.name])), [map])
  const said = useMemo((): ThreadMessage[] => {
    if (!run) return []
    const at = dater(run)
    return chat
      .filter((m) => m.who === 'user' || m.toUser)
      .map((m) => {
        const t = at(m.t)
        return { id: `r-${m.id}`, role: m.who === 'user' ? ('user' as const) : ('agent' as const), who: m.who, text: m.text, kind: m.pause ? ('question' as const) : ('text' as const), at: t === null ? undefined : new Date(t * 1000).toISOString() }
      })
  }, [run, chat])

  const menu: MenuEntry[] = [
    ...(old ? [{ label: 'Back to the chat of now', icon: 'back' as const, onPick: () => setOld(null) }] : []),
    ...(earlier.length
      ? [
          {
            label: 'Earlier chats',
            sub: earlier.length === 1 ? 'One' : `${earlier.length}, the latest first`,
            icon: 'history' as const,
            itemsLabel: 'Earlier chats of this project',
            items: earlier.slice(0, EARLIER).map((c) => ({ label: c.title, on: c.id === old?.id, onPick: () => setOld(c) })),
          },
        ]
      : []),
  ]
  const foot = run ? (
    <p className="rs-then">
      This chat is {then(run)}. To say something, <Link to={teamRoute(deptId)}>go back to now</Link>.
    </p>
  ) : now && card && !old ? (
    <div className="k-cd ask ch-ask">
      <NeedsQuestion
        item={now}
        sending={card.answer}
        onOption={card.onOption}
        onDecide={card.onDecide}
        onSend={card.onSend}
        onLater={() => setLater((s) => new Set([...s, now.messageId]))}
      />
    </div>
  ) : undefined

  return (
    <LiveChat
      variant="team"
      sid={run ? undefined : (old?.id ?? sessionId)}
      fallback={said}
      deptId={run ? undefined : deptId}
      who={old ? undefined : JOB.identity}
      state={old ? 'idle' : face}
      status={old ? 'An earlier chat' : words}
      side={old || run ? undefined : <DecideSwitch deptId={deptId} value={state.decideForMe} disabled={frozen} />}
      menu={menu}
      fold={{ folded, onFold }}
      numbers={numbers}
      flows={flows}
      placeholder={chatPlaceholder(state, chat, asks.items)}
      draftSeed={seed ?? undefined}
      teamWorking={isRunning(state) && !frozen && !isAsking(state, chat, asks.items)}
      foot={foot}
      footMessageId={now && !old ? now.messageId : undefined}
    >
      {sessionId === undefined && !run && <p className="ch-none">The {JOB.identity} has no chat with this project yet. It starts with the first thing you ask for.</p>}
      {!now && open.length > 0 && (
        <div className="k-row rs-later">
          <Mark state="ask" />
          <span className="k-gr k-t13">{open.length === 1 ? 'One question waits for you.' : `${open.length} questions wait for you.`}</span>
          <Button small onClick={() => setLater(new Set())}>
            Answer
          </Button>
        </div>
      )}
    </LiveChat>
  )
}

const then = (run: string): string => {
  const d = day(beganAt(run))
  return d === '' ? 'from an earlier run' : d === 'today' ? 'from earlier today' : `from ${d}`
}

/** The other chats this project had, the latest first. A list that cannot be read is no list: the chat works without it. */
function useEarlierChats(deptId: string | undefined, now: string | undefined): ChatSessionOut[] {
  const [chats, setChats] = useState<ChatSessionOut[]>([])
  useEffect(() => {
    if (!deptId) return
    let alive = true
    fetchChats(true).then(
      (all) => alive && Array.isArray(all) && setChats(all.filter((c) => (c.node_id === deptId || c.filed_under === deptId) && c.kind !== 'function' && c.kind !== 'step').sort((a, b) => b.last_message_id - a.last_message_id)),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [deptId])
  return chats.filter((c) => c.id !== now)
}
