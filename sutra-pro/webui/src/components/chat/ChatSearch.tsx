import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { searchChats, searchScopeOf } from '../../api/chat'
import type { ChatSearchRow, ChatSessionOut } from '../../api/chat'
import { plainMessage } from '../../lib/addressed'
import { chatName } from '../../lib/faces'
import { when } from '../../lib/when'
import { FindBox } from '../ui/controls'

/** "Look something up in this chat": the messages that hold the words, this chat's first and the older ones under them. Each opens its chat at
 *  that very message (`GET /api/chats/search`). */
export function ChatSearch({ session, deptId, onOpen }: { session?: Pick<ChatSessionOut, 'kind' | 'node_id'>; deptId?: string; onOpen: (sid: string, messageId: number) => void }): ReactElement {
  const [q, setQ] = useState('')
  const [found, setFound] = useState<{ q: string; rows: ChatSearchRow[] } | null>(null)
  const [error, setError] = useState('')
  const words = q.trim()
  const scope = searchScopeOf(session, deptId)

  useEffect(() => {
    if (!words) return
    let alive = true
    const timer = setTimeout(() => {
      searchChats(words, scope, true).then(
        (rows) => {
          if (!alive) return
          setFound({ q: words, rows })
          setError('')
        },
        (err: unknown) => alive && setError(err instanceof Error ? err.message : 'The search did not go through.'),
      )
    }, 250)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [words, scope])

  const list = (rows: ChatSearchRow[]): ReactElement => (
    <ul className="ch-hits">
      {rows.map((r) => (
        <li key={`${r.session_id}-${r.message_id}`}>
          <button type="button" className="k-li" data-sid={r.session_id} data-mid={r.message_id} onClick={() => onOpen(r.session_id, r.message_id)}>
            <span className="k-gr">
              <span className="ch-hit">{plainMessage(r.snippet)}</span>
              <span className="k-t12 k-m k-ell">{[chatName(r.session_id, r.title), when(r.at)].filter(Boolean).join(', ')}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
  const rows = found?.rows ?? []
  const older = rows.filter((r) => r.archived === true)
  return (
    <>
      <div className="ch-find">
        <FindBox label="Look something up" value={q} onChange={setQ} autoFocus />
      </div>
      <div className="ch-scroll" tabIndex={0}>
        {words !== '' && error && (
          <p className="k-t13 k-bad" role="alert">
            {error}
          </p>
        )}
        {words !== '' && !error && found?.q === words && rows.length === 0 && <p className="k-t13 k-m">No message holds these words.</p>}
        {words !== '' && list(rows.filter((r) => r.archived !== true))}
        {words !== '' && older.length > 0 && (
          <>
            <div className="k-grp">Older chats</div>
            {list(older)}
          </>
        )}
      </div>
    </>
  )
}
