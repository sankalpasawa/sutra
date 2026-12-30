import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { answerQuestion, decide } from '../../api/attention'
import { errorWords } from '../../api/client'
import { answerStepQuestion, decideForProject, systemCheck, systemSkip } from '../../api/project'
import { DECIDE_GIVES } from '../../api/startDecide'
import { Deadline } from '../../components/ask/Deadline'
import { NeedsQuestion } from '../../components/ask/NeedsQuestion'
import { Missed, PutOff } from '../../components/ask/OverBox'
import type { Sending } from '../../components/ask/Question'
import { LiveChat } from '../../components/chat/LiveChat'
import { recorded } from '../../components/chat/asked'
import { IconButton } from '../../components/ui/Button'
import { ClampText } from '../../components/ui/ClampText'
import { NO_LAST, cameLate, isDoublePress } from '../../hooks/useNeedsAnswers'
import { usePutOff } from '../../hooks/usePutOff'
import { JOB } from '../../lib/faces'
import { emptyBox, questionBox } from '../../lib/keptRequest'
import { teamRoute } from '../../lib/routes'
import { FlowName } from '../team/run/FlowName'
import { DecideSwitch } from '../team/side/DecideSwitch'
import { chatStatus } from '../team/side/chatStatus'
import { useProject } from './ProjectContext'
import { SystemCard } from './SystemCard'
import type { ProjectAsk } from './projectAsks'
import { isActive } from './projectNest'
import { FINAL, whyNoWords } from '../../lib/projectText'
import { listed } from '../../lib/words'
import { whoDecides } from './wholeRun'

/** What the line under the name says about one team alone names that team; "Nothing needs you" is true of the project. */
const OF_TEAM: Readonly<Record<string, string>> = { 'Waits for you': 'waits for you', 'The work stopped': 'stopped', Stopped: 'stopped', 'The work is done': 'is done', 'Nothing is running': 'is not at work' }

/** The chat of a project, at the right of its page: with the Chief of Staff of one of its teams, whose name stands under the face and who can be changed in
 *  the menu. What waits for you stands at its foot, from whichever team it comes, in the place of the message box: one card, which stays until it is answered,
 *  put off or settled. What comes later waits behind it, and can be turned to. */
export function ProjectChat(): ReactElement {
  const { id, snapshot, asks, steps, names, teams, ready, runOf, chatOf, setChat, whole, reload } = useProject()
  const { view, go, asked, archived, nest, state } = whole
  const [sent, setSent] = useState<Record<string, Sending>>({})
  const last = useRef(NO_LAST)
  // not before it is known whose chat this is: the chat is made anew with it, and an answer that is half written would be gone
  const open = archived || !ready ? [] : asks
  const { waiting: keys, later, back, onWriting } = usePutOff(open.map((a) => a.key), asked), waiting = open.filter((a) => keys.includes(a.key))
  const [late, setLate] = useState<ProjectAsk | null>(null), missed = late?.item && !open.some((a) => a.key === late.key) ? late.item : null
  const [at, setAt] = useState('')
  const now = waiting.find((a) => a.key === at) ?? waiting[0], here = now?.key ?? ''
  useEffect(() => setAt(here), [here])

  // the chat that you chose, else the one the question came from, else that of the team that was at work when the page opened: it does not change under your hands
  const chats = steps.filter((n) => teams.get(n.id)?.state && teams.get(n.id)?.dept.session_id).map((n) => n.id)
  const first = useRef('')
  if (first.current === '' && ready) first.current = steps.find((n) => isActive(n) && chats.includes(n.id))?.id ?? ''
  const step = [chatOf, now?.step ?? '', first.current, ...chats].find((s) => chats.includes(s)) ?? ''
  const run = runOf(step), dept = teams.get(step)?.dept
  const waits = open.some((a) => a.step === step), node = steps.find((n) => n.id === step), name = names.get(step) ?? ''
  const shut = node ? whyNoWords(snapshot.project.status, isActive(node), archived, name) : ''

  async function send(a: ProjectAsk, act: () => Promise<unknown>): Promise<void> {
    if (isDoublePress(last.current, a.key)) return
    const say = (how: Sending): void => setSent((s) => ({ ...s, [a.key]: how }))
    say({ status: 'pending' })
    try {
      await act()
      last.current = { key: a.key, at: performance.now() }
      say({ status: 'done' })
      if (a.item) emptyBox(questionBox(a.item.messageId))
      setLate(null)
      // what the team says to the answer is said in its own chat
      if (chats.includes(a.step)) setChat(a.step)
    } catch (err) {
      say({ status: 'failed', error: errorWords(err) })
      if (cameLate(err)) setLate(a)
    }
    reload() // after a refused one too: it may be settled by now
  }

  const told = run && run.run === undefined ? chatStatus(run.state, run.chat, waits ? [{ text: '' }] : []) : { words: 'Nothing is running', face: 'idle' as const }
  // the last thing said before a stop can be a question: nobody waits for its answer any more
  const { words, face } = told.face === 'wait' && node && !isActive(node) ? { words: 'Stopped', face: 'idle' as const } : told
  const { alone, asks: ask } = whoDecides(snapshot, steps, teams), called = (ids: string[]): string => listed(ids.map((s) => names.get(s) ?? ''))
  const mixed = alone.length && ask.length ? `${called(alone)} ${alone.length === 1 ? 'decides' : 'decide'} without you now, ${called(ask)} ${ask.length === 1 ? 'asks' : 'ask'} you. ` : ''
  const numbers = useMemo(() => Object.fromEntries([...(run?.hands ?? [])].map(([flow, h]) => [flow, h.builder])), [run?.hands])
  const flows = useMemo(() => Object.fromEntries((run?.map?.workflows ?? []).map((w) => [w.id, w.name])), [run?.map])

  const record = useMemo(() => recorded(run?.chat ?? []), [run?.chat])
  const flow = now?.flow ? nest?.byId.get(now.flow) : undefined
  const from = now && (flow ? <FlowName n={flow} /> : (names.get(now.step) ?? whole.name))
  const show = now && (flow || nest?.byId.has(now.step)) ? { onOpen: () => go({ tab: 'map', at: flow ? flow.id : now.step }) } : undefined
  const turn = (by: number) => (): void => setAt(waiting[(waiting.indexOf(now) + by + waiting.length) % waiting.length].key)
  const put = (a: ProjectAsk) => (): void => later(a.key)
  const limit = now?.limit && (
    <p className="k-t13 k-m">
      <Deadline of={now.limit} />
    </p>
  )
  const card = now && (
    <div className="k-cd ask ch-ask" key={now.key}>
      {now.item ? (
        <NeedsQuestion
          item={now.item}
          from={from}
          builder={flow && whole.hands.get(flow.id)?.builder}
          show={show}
          sending={sent[now.key]}
          onOption={(i) => void send(now, () => answerStepQuestion(id, now.item!.messageId, i + 1))}
          onSend={(text) => void send(now, () => answerQuestion(now.item!, text))}
          onDecide={(choice) => void send(now, () => decide(now.item!, choice))}
          onLater={put(now)}
        >
          {limit}
        </NeedsQuestion>
      ) : (
        <SystemCard card={now.system!} from={from} sending={sent[now.key]} onCheck={() => void send(now, () => systemCheck(id, now.system!.item))} onSkip={() => void send(now, () => systemSkip(id, now.system!.item))} onLater={put(now)}>
          {limit}
        </SystemCard>
      )}
    </div>
  )

  return (
    <LiveChat
      variant="team"
      sid={dept?.session_id || undefined}
      deptId={run?.deptId}
      who={JOB.identity}
      state={face}
      status={chats.length > 1 && OF_TEAM[words] ? <span className="pj-says" title={`${names.get(step)} ${OF_TEAM[words]}`}><span className="k-ell">{names.get(step)}</span><span>{` ${OF_TEAM[words]}`}</span></span> : words}
      side={run && <DecideSwitch value={state.decideForMe} title={`${mixed}For the whole project: every team takes its own suggestion and goes on. ${DECIDE_GIVES}`} disabled={archived || FINAL.includes(snapshot.project.status)} save={(on) => decideForProject(id, on)} />}
      team={chats.length > 1 ? name : ''}
      menu={chats.length > 1 ? [{ label: 'The chat of a team', sub: names.get(step), icon: 'users', itemsLabel: 'The chat of a team', items: chats.map((s) => ({ label: names.get(s) ?? s, on: s === step, onPick: () => setChat(s) })) }] : []}
      fold={{ folded: view.side === '', onFold: (folded) => go({ side: folded ? '' : 'chat', of: '' }) }}
      numbers={numbers}
      flows={flows}
      words={waits ? 'chat' : node && isActive(node) ? 'team' : undefined}
      draftSeed={asked ?? undefined}
      foot={
        card ? (
          <>
            {waiting.length > 1 && (
              <div className="k-row ch-many">
                <span className="k-gr k-t13 k-m">
                  {waiting.indexOf(now) + 1} of {waiting.length} that wait for you
                </span>
                <IconButton small icon="back" label="The one before" onClick={turn(-1)} />
                <IconButton small icon="right" label="The next one" onClick={turn(1)} />
              </div>
            )}
            {card}
          </>
        ) : (
          shut && <p className="ch-read">{shut}</p>
        )
      }
      footMessageId={now?.item?.kind === 'question' ? now.item.messageId : undefined}
      over={
        <>
          {missed && <Missed key={missed.messageId} item={missed} onClose={() => setLate(null)} />}
          {!now && open.length > 0 && <PutOff n={open.length} onAnswer={back} />}
        </>
      }
      record={record}
      onWriting={onWriting}
      onSay={() => setLate(null)}
    >
      {step === '' && ready && (
        <>
          {snapshot.request && (
            <div className="ch-you">
              <div className="ch-bubble">
                <ClampText text={snapshot.request} lines={8} className="ch-plain" />
              </div>
            </div>
          )}
          <p className="ch-none">{FINAL.includes(snapshot.project.status) ? 'No team has said anything in this project.' : 'The chat of each team stands here as soon as it begins.'}</p>
        </>
      )}
      {node && run && !shut && !isActive(node) && (
        <p className="ch-none">
          New work for {name} stands on <Link to={teamRoute(run.deptId)} className="k-lk blue">its own page</Link>.
        </p>
      )}
    </LiveChat>
  )
}
