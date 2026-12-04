/** ChatSwitcher.tsx — the tab strip across the top of the chat: the org chat and each team/division
 *  chat, with a dot badge where a team is waiting on the owner. Migration of chat_switch.js. Each tab
 *  opens that chat (onOpen); the live one is marked. */
import type { ReactElement } from 'react'
import { useEffect, useState } from 'react'
import { fetchChats } from '../../api/chat'
import type { ChatSessionOut } from '../../api/chat'
import { fetchNeedsYou } from '../../api/attention'
import { subscribeEvents } from '../../api/events'
import { LIVE } from '../../api/config'

export function ChatSwitcher({ activeSid, onOpen }: { activeSid?: string; onOpen: (sid: string) => void }): ReactElement | null {
  const [sessions, setSessions] = useState<ChatSessionOut[]>([])
  const [waiting, setWaiting] = useState<Set<string>>(new Set())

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

  return (
    <div className="lc-switch" role="tablist" aria-label="Chats">
      {tabs.map((s) => (
        <button
          key={s.id}
          type="button"
          role="tab"
          aria-selected={s.id === activeSid}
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
