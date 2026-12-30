import { useEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import type { NeedsYouItem } from '../../../api/attention'
import { fetchNodeChatSessions } from '../../../api/chat'
import type { ChatSessionOut, ThreadMessage } from '../../../api/chat'
import { setDecideForMe } from '../../../api/teamActions'
import { NeedsQuestion } from '../../../components/ask/NeedsQuestion'
import { Missed, PutOff } from '../../../components/ask/OverBox'
import { isNew } from '../../../components/chat/Composer'
import type { DraftSeed } from '../../../components/chat/Composer'
import { LiveChat } from '../../../components/chat/LiveChat'
import { recorded } from '../../../components/chat/asked'
import type { MenuEntry } from '../../../components/ui/Menu'
import { useNeedsAnswers } from '../../../hooks/useNeedsAnswers'
import { usePutOff } from '../../../hooks/usePutOff'
import { JOB } from '../../../lib/faces'
import { teamRoute } from '../../../lib/routes'
import { beganAt, day } from '../../../lib/when'
import { Link } from 'react-router-dom'
import { useRun } from '../RunContext'
import { isRunning } from '../phase'
import { asksMoney } from '../../attention/entries'
import { FlowName } from '../run/FlowName'
import { momentsOf } from '../run/hands'
import { DecideSwitch } from './DecideSwitch'
import { chatStatus } from './chatStatus'

/** The chat of a project, at the right of its page: with the Chief of Staff, on the project's own chat. The open question stands at its foot, in the
 *  place of the message box, until it is answered or put off with Later. A saved run shows what was said in it, and takes no words. */
export function ChatSide({ seed, folded, onFold }: { seed: DraftSeed | null; folded: boolean; onFold: (folded: boolean) => void }): ReactElement {
  const { deptId, dept, run, state, chat, asks, archived, map, nest, hands, standing, go, expect } = useRun()
  const sessionId = typeof dept.session_id === 'string' && dept.session_id ? dept.session_id : undefined
  const again = (_: NeedsYouItem, __: string, text: string): void => {
    asks.reload()
    expect(text)
  }
  const answers = useNeedsAnswers(again, asks.reload)
  const [old, setOld] = useState<ChatSessionOut | null>(null)
  const earlier = useEarlierChats(run ? undefined : deptId, sessionId)

  const frozen = archived || run !== undefined
  const open = frozen ? [] : asks.items
  const { waiting, later, back, onWriting } = usePutOff(open.map((i) => i.messageId), seed)
  const now = open.find((i) => i.messageId === waiting[0])
  const missed = answers.missed && !open.some((i) => i.messageId === answers.missed!.messageId) ? answers.missed : null
  // a press that begins a sentence is for the chat of now
  useEffect(() => {
    if (seed && isNew(seed)) setOld(null)
  }, [seed])
  // new work that was taken stands over the record of the last one, which has ended
  const { words, face } = standing.kind === 'working' && !isRunning(state) ? { words: 'Nothing needs you', face: 'idle' as const } : chatStatus(state, chat, open)
  const card = now && answers.cardProps(now)
  // the record names the workflow of the one question that holds the run
  const flow = now?.kind === 'question' && open.length === 1 ? nest?.byId.get(state.paused?.workflow ?? '') : undefined
  const record = useMemo(() => recorded(chat), [chat])
  const numbers = useMemo(() => Object.fromEntries([...hands].map(([id, h]) => [id, h.builder])), [hands])
  const flows = useMemo(() => Object.fromEntries((map?.workflows ?? []).map((w) => [w.id, w.name])), [map])
  const said = useMemo((): ThreadMessage[] => {
    if (!run) return []
    const at = momentsOf(run, chat)
    return chat
      .map((m, i) => ({ m, t: at[i] ?? null }))
      .filter(({ m }) => m.who === 'user' || m.toUser)
      .map(({ m, t }) => {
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
            items: earlier.map((c) => ({ label: c.title, on: c.id === old?.id, onPick: () => setOld(c) })),
          },
        ]
      : []),
  ]
  const foot = run ? (
    <p className="rs-then">
      This chat is {then(run)}. To say something, <Link to={teamRoute(deptId)}>go back to now</Link>.
    </p>
  ) : now && card && !old ? (
    <div className="k-cd ask ch-ask" key={now.messageId}>
      <NeedsQuestion
        item={now}
        from={flow ? <FlowName n={flow} /> : asksMoney(now) ? 'The budget' : undefined}
        builder={flow && hands.get(flow.id)?.builder}
        show={flow && { onOpen: () => go({ tab: 'map', at: flow.id }) }}
        sending={card.answer}
        onOption={card.onOption}
        onDecide={card.onDecide}
        onSend={card.onSend}
        onLater={() => later(now.messageId)}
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
      side={old || run ? undefined : <DecideSwitch value={state.decideForMe} disabled={frozen} save={(on) => setDecideForMe(deptId, on)} />}
      menu={menu}
      fold={{ folded, onFold }}
      numbers={numbers}
      flows={flows}
      words={open.length > 0 ? 'chat' : isRunning(state) ? 'team' : undefined}
      draftSeed={seed ?? undefined}
      foot={foot}
      footMessageId={now && !old ? now.messageId : undefined}
      over={
        !old && (
          <>
            {missed && <Missed key={missed.messageId} item={missed} onClose={answers.forget} />}
            {!now && open.length > 0 && <PutOff n={open.length} onAnswer={back} />}
          </>
        )
      }
      record={record}
      onWriting={onWriting}
      onSay={answers.forget}
    >
      {sessionId === undefined && !run && <p className="ch-none">The {JOB.identity} has no chat with this project yet. It starts with the first thing you ask for.</p>}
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
    fetchNodeChatSessions(deptId).then(
      (all) => alive && Array.isArray(all) && setChats([...all].sort((a, b) => b.last_message_id - a.last_message_id)),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [deptId])
  return chats.filter((c) => c.id !== now)
}
