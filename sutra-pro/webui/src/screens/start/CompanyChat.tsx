import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { ORG_SESSION_ID } from '../../api/orgChat'
import { fetchDecideDefault, saveDecideDefault } from '../../api/startDecide'
import { LiveChat } from '../../components/chat/LiveChat'
import { DecideSwitch } from '../team/side/DecideSwitch'

/** The chat with the Chief of Staff about every project, in the column at the right of Start. The company has this one chat, so its menu offers no other. */
export function CompanyChat({ onClose }: { onClose: () => void }): ReactElement {
  const [decide, setDecide] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    fetchDecideDefault('').then((on) => alive && setDecide(on), () => undefined)
    return () => {
      alive = false
    }
  }, [])

  return (
    <LiveChat
      variant="org"
      sid={ORG_SESSION_ID}
      status="For all your projects"
      side={decide === null ? undefined : <DecideSwitch value={decide} title="Every team takes its own suggestion and goes on. Money and approvals still come to you." save={(on) => saveDecideDefault('', on)} />}
      fold={{ folded: false, onFold: onClose }}
    />
  )
}
