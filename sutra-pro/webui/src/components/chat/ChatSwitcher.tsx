/** ChatSwitcher.tsx — the tab strip across the top of the chat: the org chat and each team/division
 *  chat, with a dot badge where a team is waiting on the owner. Migration of chat_switch.js. Each tab
 *  opens that chat (onOpen); the live one is marked.
 *
 *  Keyboard, as in the old UI (chat_switch.js `nextIndex` + home.js `onSwitchKey`): the strip is one
 *  tab stop (roving tabindex — only the chat being read is in the Tab order), ArrowLeft/ArrowRight
 *  wrap along the strip and Home/End jump to its ends. The keys move focus only; the chat is chosen
 *  with Enter or Space, which is the button's own click. */
import type { KeyboardEvent, ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { fetchChats } from '../../api/chat'
import type { ChatSessionOut } from '../../api/chat'
import { fetchNeedsYou } from '../../api/attention'
import { subscribeEvents } from '../../api/events'
import { LIVE } from '../../api/config'

/** The tab a key moves focus to, or -1 for a key the strip does not handle (chat_switch.js
 *  `nextIndex`, kept exact: the arrows wrap, Home is the first tab and End the last). */
export function nextIndex(key: string, count: number, current: number): number {
  if (!Number.isInteger(count) || count < 1 || !Number.isInteger(current)) return -1
  if (key === 'ArrowRight') return (current + 1) % count
  if (key === 'ArrowLeft') return (current - 1 + count) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return -1
}

export function ChatSwitcher({ activeSid, onOpen }: { activeSid?: string; onOpen: (sid: string) => void }): ReactElement | null {
  const [sessions, setSessions] = useState<ChatSessionOut[]>([])
  const [waiting, setWaiting] = useState<Set<string>>(new Set())
  const strip = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!LIVE) return
    let alive = true
    const load = (): void => {
      fetchChats()
        .then((s) => alive && setSessions(s.filter((x) => x.status === 'active')))
        .catch(() => {})
      fetchNeedsYou()
        .then((items) => alive && setWaiting(new Set(items.map((i) => i.sessionId))))
        .catch(() => {})
    }
    load()
    const unsub = subscribeEvents((e) => {
      if (e.type === 'chat.archived' || e.type === 'project.created' || e.type === 'needs_you.changed') load()
    }, ['chat', 'project', 'needs_you'])
    return () => {
      alive = false
      unsub()
    }
  }, [])

  if (!LIVE || sessions.length <= 1) return null
  const order = (s: ChatSessionOut): number => (s.kind === 'org' ? 0 : s.kind === 'department' ? 1 : s.kind === 'division' ? 2 : 3)
  const tabs = sessions.slice().sort((a, b) => order(a) - order(b) || a.title.localeCompare(b.title))
  // one tab stop for the whole strip: the chat being read, or its first tab when the open chat is
  // not one of them (the node drawer's own chat, say).
  const stop = tabs.some((s) => s.id === activeSid) ? activeSid : tabs[0]?.id

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const el = strip.current
    if (!el) return
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('button[role="tab"]'))
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const to = nextIndex(e.key, buttons.length, at)
    if (at < 0 || to < 0) return
    e.preventDefault()
    buttons[to].focus()
  }

  return (
    <div className="lc-switch" role="tablist" aria-label="Chats" ref={strip} onKeyDown={onKeyDown}>
      {tabs.map((s) => (
        <button
          key={s.id}
          type="button"
          role="tab"
          aria-selected={s.id === activeSid}
          tabIndex={s.id === stop ? 0 : -1}
          className={`lc-tab${s.id === activeSid ? ' on' : ''}`}
          onClick={() => onOpen(s.id)}
        >
          {s.kind === 'org' ? 'Company' : s.title}
          {waiting.has(s.id) && <span className="lc-tab-badge" aria-label="waiting for you" />}
        </button>
      ))}
    </div>
  )
}
