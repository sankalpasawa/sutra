import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { fetchNeedsYou } from '../../api/attention'
import { fetchChats } from '../../api/chat'
import type { ChatSessionOut } from '../../api/chat'
import { LiveChat } from './LiveChat'
import { chatHitHref, focusMessageIdFrom } from './hitlink'

const ORDER: Partial<Record<ChatSessionOut['kind'], number>> = { org: 0, department: 1, division: 2 }

/** One chat as a page of its own, `/chat/:sid`: what a search hit and a card in a chat open. `?m=<message id>` lands on that very message. Every
 *  other chat of the app is in the menu under its name, with a mark at the ones that wait for the owner. */
export function ChatPage(): ReactElement {
  const { sid } = useParams<{ sid: string }>()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [chats, setChats] = useState<ChatSessionOut[]>([])
  const [waits, setWaits] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    let alive = true
    fetchChats().then(
      (all) => alive && setChats(all.filter((c) => c.status === 'active' && c.kind in ORDER)),
      () => undefined,
    )
    fetchNeedsYou().then(
      (all) => alive && setWaits(new Set(all.map((i) => i.sessionId))),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [sid])

  const name = (c: ChatSessionOut): string => (c.kind === 'org' ? 'Company' : c.title)
  const others = chats.filter((c) => c.id !== sid).sort((a, b) => (ORDER[a.kind] ?? 9) - (ORDER[b.kind] ?? 9) || a.title.localeCompare(b.title))
  return (
    <div className="k-screen">
      <LiveChat
        sid={sid}
        variant={sid === 'cs_org' ? 'org' : 'team'}
        menu={
          others.length > 0
            ? [{ label: 'Another chat', icon: 'msg', itemsLabel: 'Chats', items: others.map((c) => ({ label: name(c), mark: waits.has(c.id) ? 'ask' : undefined, to: chatHitHref(c.id) })) }]
            : []
        }
        focusMessageId={focusMessageIdFrom(params)}
        onOpenChat={(s, messageId) => navigate(chatHitHref(s, messageId))}
      />
    </div>
  )
}
