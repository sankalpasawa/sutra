import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchChats } from '../../api/chat'
import type { ChatSessionOut } from '../../api/chat'
import { ORG_SESSION_ID } from '../../api/orgChat'
import { fetchDecideDefault, saveDecideDefault } from '../../api/startDecide'
import { LiveChat } from '../../components/chat/LiveChat'
import type { MenuEntry } from '../../components/ui/Menu'
import { Switch } from '../../components/ui/controls'

const EARLIER = 12

/** The chat with the Chief of Staff about every project, in the column at the right of Start. */
export function CompanyChat({ onClose }: { onClose: () => void }): ReactElement {
  const navigate = useNavigate()
  const [chats, setChats] = useState<ChatSessionOut[]>([])
  const [decide, setDecide] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    fetchChats(true).then((all) => alive && setChats(all.filter((c) => c.status === 'archived' && c.id !== ORG_SESSION_ID)), () => undefined)
    fetchDecideDefault('').then((on) => alive && setDecide(on), () => undefined)
    return () => {
      alive = false
    }
  }, [])

  const flip = (on: boolean): void => {
    setDecide(on)
    saveDecideDefault('', on).then(setDecide, () => setDecide(!on))
  }
  const earlier = [...chats].sort((a, b) => b.last_message_id - a.last_message_id)
  const menu: MenuEntry[] = earlier.length
    ? [
        {
          label: 'Earlier chats',
          sub: earlier.length === 1 ? 'One' : `${earlier.length}, the latest first`,
          icon: 'history',
          itemsLabel: 'Earlier chats',
          items: earlier.slice(0, EARLIER).map((c) => ({ label: c.title, onPick: () => navigate(`/chat/${encodeURIComponent(c.id)}`) })),
        },
      ]
    : []
  return (
    <LiveChat
      variant="org"
      sid={ORG_SESSION_ID}
      status="For all your projects"
      placeholder="Ask anything, or tell the team a change…"
      side={decide === null ? undefined : <Switch small label="Decide for me" checked={decide} title="Every team takes its own suggestion and goes on. Money and approvals still come to you." onChange={flip} />}
      menu={menu}
      fold={{ folded: false, onFold: onClose }}
    />
  )
}
