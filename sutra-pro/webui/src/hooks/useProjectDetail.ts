import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { subscribeEvents } from '../api/events'
import { fetchProjectAudit, fetchProjectMessages, fetchProjectSnapshot } from '../api/project'
import type { AuditRow, NodeMessage, ProjectSnapshot } from '../api/project'

export interface ProjectData {
  snapshot: ProjectSnapshot
  audit: AuditRow[]
  messages: NodeMessage[]
}

export type ProjectDetailState = { status: 'loading' } | { status: 'ready'; data: ProjectData } | { status: 'missing' } | { status: 'error'; message: string }

export interface UseProjectDetail {
  state: ProjectDetailState
  /** Read the project again now (after something was pressed). */
  reload: () => void
}

/** Events that change what the page of a project shows. */
const REFRESH_ON = new Set(['project.created', 'project.updated', 'project.message', 'node.updated', 'task.updated', 'server.hello', 'server.resync'])
const COALESCE_MS = 400
const SLOW_MS = 20000
/** The most rows the server gives in one read of /audit or /messages (nodes_store.py clamps `limit` to 500). */
export const READ_PAGE = 500
const TERMINAL = new Set(['done', 'done_with_open_items', 'stopped', 'failed'])

/** Every row of a list that grows by `seq`, read from where `have` stops: the server returns the LOWEST rows above `after`, so one read of 500 loses the
 *  newest of a longer list. It reads `after=<last seq>` until a read comes back short. A read that fails keeps the rows got so far (the next refresh goes
 *  on from there). */
async function readRest<T extends { seq: number }>(have: T[], read: (after: number, limit: number) => Promise<T[]>): Promise<T[]> {
  let rows = have
  for (;;) {
    const after = rows[rows.length - 1]?.seq ?? 0
    let got: T[]
    try {
      got = await read(after, READ_PAGE)
    } catch {
      return rows
    }
    const last = Array.isArray(got) ? got[got.length - 1] : undefined
    if (!last || last.seq <= after) return rows
    rows = rows.concat(got)
    if (got.length < READ_PAGE) return rows
  }
}

/** One project of several teams: GET /api/projects/{id}, its /audit and its /messages (every row, 500 at a time; a refresh reads only what came since),
 *  read again on the events above. A project that does not exist (404) is `missing`; a refresh that fails keeps what is shown. */
export function useProjectDetail(id: string | undefined): UseProjectDetail {
  const [state, setState] = useState<ProjectDetailState>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  const over = useRef(false)
  // the rows read so far, of the project they belong to: both lists only ever grow
  const held = useRef<{ id: string; audit: AuditRow[]; messages: NodeMessage[] }>({ id: '', audit: [], messages: [] })

  useEffect(() => {
    if (!id) {
      setState({ status: 'missing' })
      return
    }
    if (held.current.id !== id) {
      held.current = { id, audit: [], messages: [] }
      setState({ status: 'loading' })
    }
    let alive = true
    let coalesce: ReturnType<typeof setTimeout> | null = null

    const load = (): void => {
      Promise.all([
        fetchProjectSnapshot(id),
        readRest(held.current.audit, (after, limit) => fetchProjectAudit(id, after, limit)),
        readRest(held.current.messages, (after, limit) => fetchProjectMessages(id, after, limit)),
      ]).then(
        ([snapshot, audit, messages]) => {
          if (!alive) return
          over.current = TERMINAL.has(snapshot.project.status) && !snapshot.project.paused
          // two reads in flight read from the same start: the longer one holds the other's rows
          if (audit.length > held.current.audit.length) held.current.audit = audit
          if (messages.length > held.current.messages.length) held.current.messages = messages
          setState({ status: 'ready', data: { snapshot, audit: held.current.audit, messages: held.current.messages } })
        },
        (err: unknown) => {
          if (!alive) return
          if (err instanceof ApiError && err.status === 404) setState({ status: 'missing' })
          // only a first read turns into an error
          else setState((prev) => (prev.status === 'ready' ? prev : { status: 'error', message: err instanceof Error ? err.message : 'This project could not be read.' }))
        },
      )
    }
    const invalidate = (): void => {
      if (coalesce !== null) return
      coalesce = setTimeout(() => {
        coalesce = null
        load()
      }, COALESCE_MS)
    }

    load()
    const unsubscribe = subscribeEvents((e) => {
      if (REFRESH_ON.has(e.type)) invalidate()
    }, ['project', 'node', 'task'])
    // a slow read while the project is not finished covers an event that was missed
    const slow = setInterval(() => {
      if (!over.current) load()
    }, SLOW_MS)
    return () => {
      alive = false
      if (coalesce !== null) clearTimeout(coalesce)
      clearInterval(slow)
      unsubscribe()
    }
  }, [id, tick])

  return { state, reload }
}
