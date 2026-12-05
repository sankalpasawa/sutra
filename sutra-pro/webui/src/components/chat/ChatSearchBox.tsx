/** ChatSearchBox.tsx — in-chat search scoped to this chat: a title + snippet per match, active chats
 *  first and archived ones under "Older chats". Migration of chat_search.js (results/scope).
 *
 *  A hit names the chat AND the message that matched (GET /api/chats/search, chat_v2.py:127-134), and
 *  `onOpen` is handed both: the caller opens `/chat/<sid>?m=<message id>` (hitlink.ts) so the chat
 *  lands on that message. Dropping the id would leave the owner at the newest line instead. */
import type { ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { searchChats, searchScopeOf } from '../../api/chat'
import type { ChatSearchRow, ChatSessionOut } from '../../api/chat'
import { Icon } from '../ui/Icon'

export function ChatSearchBox({
  session,
  deptId,
  onOpen,
}: {
  session?: Pick<ChatSessionOut, 'kind' | 'node_id'>
  deptId?: string
  onOpen?: (sid: string, messageId: number) => void
}): ReactElement {
  const [q, setQ] = useState('')
  const [includeArchived, setIncludeArchived] = useState(false)
  const [rows, setRows] = useState<ChatSearchRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    const words = q.trim()
    if (!words) {
      setRows(null)
      setError(undefined)
      return
    }
    const scope = searchScopeOf(session, deptId)
    timer.current = setTimeout(() => {
      setBusy(true)
      searchChats(words, scope, includeArchived)
        .then((r) => {
          setRows(r)
          setError(undefined)
        })
        .catch((err) => setError(err instanceof Error ? err.message : 'Search failed.'))
        .finally(() => setBusy(false))
    }, 250)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [q, includeArchived, session, deptId])

  const active = (rows ?? []).filter((r) => r.archived !== true)
  const older = (rows ?? []).filter((r) => r.archived === true)

  const row = (r: ChatSearchRow): ReactElement => (
    <li key={`${r.session_id}-${r.message_id}`} className="lc-sr">
      <button
        type="button"
        className="linkbtn"
        data-sid={r.session_id}
        data-mid={r.message_id}
        onClick={() => onOpen?.(r.session_id, r.message_id)}
      >
        <b>{r.title || r.session_id}</b> <span>{r.snippet}</span>
      </button>
    </li>
  )

  return (
    <div className="lc-search">
      <div className="lc-search-in">
        <Icon name="search" size={14} />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this chat…" aria-label="Search this chat" />
        <label className="lc-search-arch">
          <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} />
          Older chats
        </label>
      </div>
      {error && (
        <p className="lc-search-empty" role="alert">
          {error}
        </p>
      )}
      {!error && rows !== null && !busy && active.length === 0 && older.length === 0 && <p className="lc-search-empty">Nothing found.</p>}
      {active.length > 0 && <ul className="lc-sr-list">{active.map(row)}</ul>}
      {older.length > 0 && (
        <>
          <p className="lc-sr-head">Older chats</p>
          <ul className="lc-sr-list older">{older.map(row)}</ul>
        </>
      )}
    </div>
  )
}
