import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { fetchTeamAgents } from '../../api/chat'
import type { ChatSessionOut, TeamAgent, ThreadMessage } from '../../api/chat'
import { useLiveChat } from '../../hooks/useLiveChat'
import { useReadTo } from '../../hooks/useUnseenMessages'
import type { FlowNames } from '../../lib/addressed'
import { JOB, chatName, faceOf, isJob } from '../../lib/faces'
import type { AgentKey } from '../../api/types'
import { Button, IconButton } from '../ui/Button'
import { Face } from '../ui/Face'
import type { FaceState } from '../ui/Face'
import { Icon } from '../ui/Icon'
import { Menu } from '../ui/Menu'
import type { MenuEntry, MenuItem } from '../ui/Menu'
import { Waiting } from '../ui/States'
import { Switch } from '../ui/controls'
import { ChatRuns } from './ChatRuns'
import { ChatSearch } from './ChatSearch'
import { Composer, isNew } from './Composer'
import type { DraftSeed } from './Composer'
import { Answering, Message } from './Message'
import type { Speaker } from './Message'
import { answersIn } from './asked'
import type { Recorded } from './asked'
import { messageKey } from './hitlink'
import { distance, lastId, newCount, pillLabel } from './scroll'
import '../../styles/session.css'
import '../../styles/chat.css'

// every page with a chat has this file, and few open a session: it is loaded when one is first opened
const AgentSession = lazy(() => import('../session/AgentSession').then((m) => ({ default: m.AgentSession })))
const AgentSessionPanel = lazy(() => import('../session/AgentSessionPanel').then((m) => ({ default: m.AgentSessionPanel })))

/** What each function is good to talk to about. */
const ABOUT: Record<AgentKey, string> = {
  identity: 'for anything',
  adaptation: 'how the work is split',
  priority: 'what it costs',
  coordination: 'who does what, and when',
  audit: 'what was checked',
}
/** How many of the newest messages a chat shows; "Earlier messages" adds this many more. */
const WINDOW = 100

export interface LiveChatProps {
  /** The chat of this page. Another chat (an agent of the team, one a search found) opens in its place, in the same column. */
  sid?: string
  variant?: 'org' | 'team' | 'node'
  /** Who answers. Without a name the chat's own title stands over it. */
  who?: string
  /** What they do now, for the face, and one line of it under the name. */
  state?: FaceState
  status?: ReactNode
  /** At the right of the head (the switch "Decide for me"). */
  side?: ReactNode
  /** The column can be folded to a strip: the page keeps whether it is. Without it the chat fills the room it is given. */
  fold?: { folded: boolean; onFold: (folded: boolean) => void }
  /** The page's own entries at the top of the menu under the name. */
  menu?: ReadonlyArray<MenuEntry>
  /** The team that takes a change, by its name, where the page has the chats of several. */
  team?: string
  /** The team whose agents can be talked to, and the numbers the page gives its builders (by workflow id). */
  deptId?: string
  numbers?: Readonly<Record<string, number>>
  /** The names of the run's workflows, for a message that is for one of them (by workflow id). */
  flows?: FlowNames
  /** What is shown when there is no chat to read. */
  fallback?: ThreadMessage[]
  /** Open another chat (at one message) somewhere else than here. Without it, it opens in this column. */
  onOpenChat?: (sid: string, messageId?: number) => void
  /** Land on one message instead of the newest: scroll to it and mark it. */
  focusMessageId?: number
  /** Who takes the words: the team, that is at work with this chat (`team`, and always so in the company's chat); the chat itself, while the team waits
   *  for an answer to its own question (`chat`); else the chat itself, with a button that gives them to the team. */
  words?: 'team' | 'chat'
  draftSeed?: DraftSeed
  /** Shown after the last message. */
  children?: ReactNode
  /** In the place of the message box: the open question, and the id of its message, which then does not stand in the thread as well. */
  foot?: ReactNode
  footMessageId?: number
  /** What you answered, as the record of the run has it: for an answer that did not go through this chat. */
  record?: readonly Recorded[]
  /** One line directly over the message box, or over what stands in its place. */
  over?: ReactNode
  /** The cursor came into the message box, or left it. */
  onWriting?: (on: boolean) => void
  /** Something was sent from the message box of this chat. */
  onSay?: () => void
}

/** The one chat of the app: at the right of a project, of Start (the company's chat), and as a page of its own. A face and a name
 *  with one menu (whom to talk to, look something up, what it runs on), what was said, and the message box. The words go to the team's run while it
 *  works (D698). Where nothing runs the model of the chat answers, and a new run starts only with "Let the team do it": a question costs no run. With
 *  "Ask only" that model changes nothing. */
export function LiveChat(props: LiveChatProps): ReactElement {
  const { sid, onOpenChat, focusMessageId } = props
  // the button that folds the chat goes with it: the focus goes to the one that opens it, and back again
  const pressed = useRef(false), page = props.fold
  useEffect(() => void (pressed.current = false), [page?.folded])
  const fold = page && {
    folded: page.folded,
    focus: pressed.current,
    onFold: (to: boolean): void => {
      pressed.current = true
      page.onFold(to)
    },
  }
  const [other, setOther] = useState<{ sid: string; message?: number; agent?: TeamAgent } | null>(null)
  useEffect(() => setOther(null), [sid])
  // words that begin here are for the chat of the page
  useEffect(() => {
    if (props.draftSeed && isNew(props.draftSeed)) setOther(null)
  }, [props.draftSeed])
  const open = useCallback(
    (to: string, message?: number, agent?: TeamAgent): void => {
      if (onOpenChat) onOpenChat(to, message)
      else setOther(to === sid && message === undefined ? null : { sid: to, message, agent })
    },
    [sid, onOpenChat],
  )
  const name = props.who || (props.variant === 'org' ? JOB.identity : '')

  if (fold?.folded)
    return (
      <aside className="chat-strip" aria-label={`Chat with the ${name || 'team'}, folded`}>
        <IconButton icon="panelR" size={15} label="Open the chat" autoFocus={fold.focus} onClick={() => fold.onFold(false)} />
        <Face kind="identity" size={28} state={props.state} />
        <span className="chat-strip-words">{props.status}</span>
      </aside>
    )
  return <Chat key={`${other?.sid ?? sid ?? ''}:${other?.message ?? focusMessageId ?? ''}`} {...props} fold={fold} shown={other?.sid ?? sid} other={other} open={open} name={name} />
}

type Look = 'chat' | 'search' | 'session'

function Chat({
  shown,
  other,
  open,
  name,
  sid,
  state,
  status,
  side,
  fold,
  menu = [],
  team,
  deptId,
  numbers = {},
  flows,
  fallback = [],
  focusMessageId,
  words,
  draftSeed,
  children,
  foot,
  footMessageId,
  record,
  over,
  onWriting,
  onSay,
}: LiveChatProps & { fold?: { focus: boolean }; shown?: string; other: { sid: string; message?: number; agent?: TeamAgent } | null; open: (sid: string, message?: number, agent?: TeamAgent) => void; name: string }): ReactElement {
  const home = shown === sid
  const chat = useLiveChat(shown, home ? fallback : [])
  const answers = useMemo(() => answersIn(chat.messages, record), [chat.messages, record])
  const [look, setLook] = useState<Look>('chat')
  const [wide, setWide] = useState(false)
  const [ask, setAsk] = useState(false)
  useEffect(() => {
    if (draftSeed && isNew(draftSeed)) setLook('chat')
  }, [draftSeed])

  /* ---- who is on the other side ---- */
  const [agents, setAgents] = useState<TeamAgent[]>([])
  const readAgents = useCallback((): void => {
    if (deptId) fetchTeamAgents(deptId).then((a) => setAgents(Array.isArray(a) ? a : []), () => undefined)
  }, [deptId])
  useEffect(readAgents, [readAgents])

  const agent = other?.agent ?? agents.find((a) => a.session_id === shown)
  const builder = (a: TeamAgent): string => (numbers[a.agent] ? `Builder ${numbers[a.agent]}` : 'Builder')
  const who = (a: TeamAgent): string => (a.kind === 'function' ? (isJob(a.agent) ? JOB[a.agent] : a.label) : builder(a))
  const them: Speaker = home || !agent ? { kind: 'identity' } : { kind: faceOf(agent.agent) ?? 'builder', no: numbers[agent.agent] }
  const title = home || !agent ? (home && name) || (chat.session && chatName(chat.session.id, chat.session.title)) || name || 'Chat' : who(agent)
  const line = chat.live ? 'Is writing to you' : home ? status : agent ? (agent.kind === 'function' && isJob(agent.agent) ? ABOUT[agent.agent] : agent.title || agent.label) : 'An older chat'

  const talk = (a: TeamAgent): MenuItem => ({
    label: who(a),
    sub: a.kind === 'function' && isJob(a.agent) ? ABOUT[a.agent] : a.title || a.label,
    face: { kind: faceOf(a.agent) ?? 'builder', no: numbers[a.agent] },
    on: a.session_id === shown,
    onPick: () => open(a.session_id, undefined, a),
  })
  // the chat of the page is the Chief of Staff's: its own agent chat is not a second one
  const functions = agents.filter((a) => a.kind === 'function' && a.agent !== 'identity')
  const builders = agents.filter((a) => a.kind !== 'function').sort((a, b) => Number(b.live) - Number(a.live) || (b.last_at ?? '').localeCompare(a.last_at ?? ''))
  const first = builders.find((a) => a.live)
  const others = builders.filter((a) => a !== first)
  const people: Array<MenuEntry | false> =
    agents.length === 0
      ? home || !sid
        ? []
        : [{ label: name || 'Back to the chat', icon: 'back', onPick: () => open(sid) }]
      : [
          { label: name || JOB.identity, sub: ABOUT.identity, face: { kind: 'identity' }, on: home, onPick: () => sid && open(sid) },
          ...functions.map(talk),
          first ? talk(first) : false,
          '-',
          others.length > 0 && { label: first ? 'Another builder' : 'A builder', icon: 'users', items: others.slice(0, 40).map(talk), itemsLabel: 'Builders' },
        ]

  /* ---- what was said: follow the newest line until the reader moves up ---- */
  const target = other?.message ?? (home ? focusMessageId : undefined)
  const hit = target === undefined ? '' : messageKey(target)
  const scroll = useRef<HTMLDivElement>(null)
  const [parked, setParked] = useState(hit !== '')
  const [seen, setSeen] = useState(0)
  useReadTo(shown, seen)
  const before = useRef(chat.messages.length)
  const above = useRef(0)
  const tall = useRef(0)
  const follows = useRef(true)
  const said = useRef(chat.messages)
  said.current = chat.messages
  // the last message when this chat was opened, or when you last moved in it: a question from before it holds nothing back
  const past = useRef<number | null>(null)
  if (past.current === null && chat.status === 'ready') past.current = lastId(chat.messages)
  /** Down to the end, and no further than the head of a question that came after your last words and waits for you. */
  const goDown = useCallback((el: HTMLElement): void => {
    el.scrollTop = el.scrollHeight
    const after = Math.max(past.current ?? 0, lastId(said.current.filter((m) => m.role === 'user')))
    const ask = [...el.querySelectorAll('.cc-ask')].map((card) => card.closest<HTMLElement>('[data-mid]')!).find((m) => lastId([{ id: m.dataset.mid! }]) > after)
    if (ask) el.scrollTop += Math.min(0, ask.getBoundingClientRect().top - el.getBoundingClientRect().top - 12)
    above.current = el.scrollTop
    tall.current = el.scrollHeight
  }, [])
  useLayoutEffect(() => {
    const el = scroll.current
    if (!el) return
    const grew = chat.messages.length > before.current
    before.current = chat.messages.length
    if (grew) follows.current = true
    if (!parked && (grew || distance(el) <= 24)) {
      goDown(el)
      setSeen(lastId(chat.messages))
    }
  }, [chat.messages, chat.live, parked, look, goDown])
  // a card grows after it came, when its question is read: the end stays in sight until the reader moves up, or opens something in the chat
  useEffect(() => {
    const el = scroll.current
    if (!el?.firstElementChild || parked || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => {
      if (follows.current) goDown(el)
    })
    watch.observe(el.firstElementChild)
    return () => watch.disconnect()
  }, [parked, look, goDown])
  const touched = (): void => void (follows.current = false)
  const onScroll = (): void => {
    const el = scroll.current
    if (!el) return
    // when something above grows, the browser moves the chat along by itself: only a move at the same height is yours
    if (el.scrollHeight === tall.current && Math.abs(el.scrollTop - above.current) > 1) past.current = lastId(chat.messages)
    if (distance(el) <= 24) {
      setParked(false)
      setSeen(lastId(chat.messages))
    } else if (el.scrollTop < above.current - 1) setParked(true)
    above.current = el.scrollTop
    tall.current = el.scrollHeight
  }
  const toNewest = (): void => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
    past.current = lastId(chat.messages)
    setParked(false)
    setSeen(lastId(chat.messages))
  }

  // one message a search found: in view once the history that holds it is here
  const landed = useRef(false)
  useLayoutEffect(() => {
    const el = scroll.current
    if (hit === '' || landed.current || !el) return
    const node = el.querySelector<HTMLElement>(`[data-mid="${hit}"]`)
    if (!node) return
    landed.current = true
    el.scrollTop = Math.max(0, node.offsetTop - Math.floor(el.clientHeight / 3))
  }, [hit, chat.messages])

  // a window over what was loaded: the newest messages, back to the one that was looked for
  const [more, setMore] = useState(WINDOW)
  const at = hit === '' ? -1 : chat.messages.findIndex((m) => m.id === hit)
  const count = Math.max(more, at >= 0 ? chat.messages.length - at : 0)
  const hidden = Math.max(0, chat.messages.length - count)
  const height = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = scroll.current
    if (el && height.current !== null) el.scrollTop += el.scrollHeight - height.current // stay on the line that was being read
    height.current = null
  }, [count])

  // once an answer is written here the newest words stand over the message box, and stay there when it is whole
  const [talks, setTalks] = useState(false)
  if (chat.live && !talks) setTalks(true)

  const pill = parked ? pillLabel(newCount(chat.messages, seen), { live: chat.replying }) : ''
  const session = chat.session
  // the raw session is read again whenever the chat moves
  const moved = `${session?.live?.seq ?? ''}:${lastId(chat.messages)}:${chat.live?.state ?? ''}:${chat.live?.blocks.length ?? 0}`

  // words for a team at work never begin a run by themselves: the work can end while they are on their way
  const takes = !chat.canAskModel || shown === 'cs_org' ? 'team' : !home ? undefined : words === 'team' ? 'aside' : words
  const give: typeof chat.say = (text, files, via) => {
    chat.say(text, files, via)
    setParked(false)
    if (home) onSay?.()
  }
  const hint = chat.isAgentChat
    ? `A note for the ${title}, read at the next step…`
    : ask
      ? 'Ask a question. Nothing is changed…'
      : `Ask anything, or tell ${(home && team) || 'the team'} a change…`

  return (
    <aside className={`chat${fold ? ' col' : ''}`} aria-label={(home && name) || agent ? `Chat with the ${title}` : `Chat, ${title}`}>
      <header className="ch-head">
        <Face kind={them.kind} no={them.no} size={28} state={home ? state : agent?.live ? 'work' : 'idle'} />
        <Menu
          label="This chat"
          width={336}
          align="start"
          items={[
            ...menu,
            menu.length > 0 && '-',
            ...people,
            shown !== undefined && { label: 'Look something up in this chat', icon: 'search', onPick: () => setLook('search') },
            shown !== undefined && { label: 'Every word of it', sub: 'its raw session, step by step', icon: 'code', onPick: () => setLook('session') },
            shown !== undefined && !chat.isAgentChat && '-',
            shown !== undefined && !chat.isAgentChat && 'This chat runs on',
            shown !== undefined && !chat.isAgentChat && { node: <ChatRuns providers={chat.providers} load={chat.loadProviders} onChoose={chat.choose} /> },
            chat.canAskModel && chat.providers?.ask === true && { node: <Switch label="Ask only, change nothing" title="It answers from the files, and nothing is changed." checked={ask} onChange={setAsk} /> },
          ]}
          trigger={(p) => (
            <button
              type="button"
              className="ch-who"
              {...p}
              onClick={() => {
                readAgents()
                p.onClick()
              }}
            >
              <span className="ch-name">
                <span className="k-ell">{title}</span>
                <Icon name="down" size={12} />
              </span>
              {line && <span className="ch-line k-ell">{line}</span>}
            </button>
          )}
        />
        {home && side}
        {fold && <IconButton icon="panelR" size={15} label="Fold the chat" autoFocus={fold.focus} onClick={() => fold.onFold(true)} />}
      </header>

      {look !== 'chat' && (
        <div className="ch-back">
          <Button look="ghost" small icon="back" onClick={() => setLook('chat')}>
            Back to the chat
          </Button>
          {look === 'session' && agent && (
            <Button look="ghost" small icon="expand" onClick={() => setWide(true)}>
              Open wide
            </Button>
          )}
        </div>
      )}
      {look === 'search' ? (
        <ChatSearch session={session} deptId={deptId} onOpen={(s, m) => (s === shown ? open(s, m, agent) : open(s, m))} />
      ) : look === 'session' && shown ? (
        <Suspense fallback={<Waiting label="Opening the session" />}>
          <AgentSession sessionId={shown} variant="column" refreshKey={moved} onClose={() => setLook('chat')} />
        </Suspense>
      ) : (
        <>
          <div className={`ch-scroll${(home && foot) || talks ? ' low' : ''}`} ref={scroll} onScroll={onScroll} onPointerDown={touched} onKeyDown={touched} tabIndex={0}>
            <div className="ch-thread">
              {chat.error !== undefined && (
                <p className="k-t13 k-bad" role="alert" title={chat.error}>
                  This chat could not be read.{' '}
                  <button type="button" className="k-lk blue" onClick={chat.reload}>
                    Try again
                  </button>
                </p>
              )}
              {shown !== undefined && chat.status === 'ready' && chat.messages.length === 0 && !chat.live && <p className="ch-none">{chat.isAgentChat ? 'Nothing was said here yet.' : 'Nothing yet. Write the first line.'}</p>}
              {hidden > 0 && (
                <Button
                  look="ghost"
                  small
                  onClick={() => {
                    height.current = scroll.current?.scrollHeight ?? null
                    setMore(count + WINDOW)
                  }}
                >
                  Earlier messages
                </Button>
              )}
              {chat.messages.slice(hidden).filter((m) => !home || footMessageId === undefined || m.id !== messageKey(footMessageId)).map((m) => (
                <Message key={m.id} m={m} speaker={them} hit={hit !== '' && m.id === hit} asked={answers.questions.get(m.id)} words={answers.words.get(m.id)} flows={flows} onRetry={chat.retrySend} onDrop={chat.dropSend} />
              ))}
              {chat.live && chat.live.state !== 'done' && <Answering turn={chat.live} speaker={them} onRetry={chat.retryTurn} />}
              {chat.trouble && (
                <p className="k-t12 k-bad" role="alert">
                  {chat.trouble}
                </p>
              )}
              {home && children}
            </div>
          </div>
          {pill && (
            <div className="ch-new">
              <Button small icon="down" onClick={toNewest}>
                {pill}
              </Button>
            </div>
          )}
          {home && over}
          {(home && foot) ||
            (chat.isAgentChat && !words ? (
              <p className="ch-read">A note reaches it only while its run works.</p>
            ) : shown === undefined || (session && !chat.canSend && !chat.isAgentChat) ? (
              <p className="ch-read">This chat can be read, not written in.</p>
            ) : (
              <Composer
                sid={shown}
                who={title}
                placeholder={hint}
                seed={home ? draftSeed : undefined}
                known={session !== undefined}
                note={chat.isAgentChat}
                replying={chat.replying}
                onSend={(text, files) => give(text, files, ask ? 'ask' : (takes ?? 'chat'))}
                onTeam={takes || ask || chat.isAgentChat ? undefined : (text, files) => give(text, files, 'team')}
                onStop={chat.stop}
                onWriting={home ? onWriting : undefined}
              />
            ))}
        </>
      )}
      {wide && agent && (
        <Suspense fallback={null}>
          <AgentSessionPanel agent={agent} deptId={deptId} onClose={() => setWide(false)} />
        </Suspense>
      )}
    </aside>
  )
}

export type { ChatSessionOut }
