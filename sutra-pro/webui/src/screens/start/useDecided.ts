import { useCallback, useEffect, useState } from 'react'
import { subscribeEvents } from '../../api/events'
import { fetchDecided } from '../../api/decided'
import type { DecidedFeed } from '../../api/decided'

/** The stream frames that can add an answer Sutra gave: a project's audit grows with its nodes and its questions. */
const DECIDED_EVENTS: ReadonlySet<string> = new Set(['project.updated', 'node.updated', 'needs_you.changed', 'server.resync'])
const DECIDED_TOPICS = ['project', 'node', 'needs_you', 'server']

/** What Decide for me answered across the projects (GET /api/decided), read when the page opens and again on the stream frames above. `null`
 *  until it has been read, and for good when the read fails (the route is off without the nodes feature): the page then draws nothing. */
export function useDecided(): DecidedFeed | null {
  const [feed, setFeed] = useState<DecidedFeed | null>(null)
  const [nonce, setNonce] = useState(0)
  const reload = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    let alive = true
    fetchDecided().then(
      (f) => alive && setFeed(f),
      () => alive && setFeed((prev) => prev), // a failed refresh keeps what is shown
    )
    return () => {
      alive = false
    }
  }, [nonce])

  useEffect(
    () =>
      subscribeEvents((e) => {
        if (DECIDED_EVENTS.has(e.type)) reload()
      }, DECIDED_TOPICS),
    [reload],
  )
  return feed
}
