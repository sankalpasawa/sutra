import { useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { titleFor } from '../../api/notify'
import type { NotifyRef } from '../../api/notify'
import { useAttention, useNeedsYouCount } from '../../hooks/useAttention'
import { useNotifications } from '../../hooks/useNotifications'
import { askKey, taskKey } from '../../screens/attention/entries'
import { readLetBe } from '../../screens/attention/letBe'

/** What the frame says about the work that waits, whichever page is open: the number before the title of the window (the same as in the sidebar), and
 *  the notices on the desktop. A pressed notice opens its line on Attention. */
export function Notices(): null {
  const navigate = useNavigate()
  const waiting = useNeedsYouCount()
  const { state } = useAttention()
  useEffect(() => {
    document.title = titleFor(document.title, waiting)
  }, [waiting])
  const show = useCallback((ref: NotifyRef) => navigate(`/attention?open=${ref.taskId ? taskKey(ref.taskId) : askKey(ref.messageId ?? 0)}`), [navigate])
  useNotifications(state.status === 'ready' ? state.data : null, readLetBe, show)
  return null
}
