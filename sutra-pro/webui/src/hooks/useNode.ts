import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../api/client'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import { fetchNode, mapNode, mockNode } from '../api/node'
import type { NodeView } from '../api/node'

export type NodeState =
  | { status: 'loading' }
  | { status: 'ready'; node: NodeView }
  | { status: 'missing' }
  | { status: 'error'; message: string }

/** Events that change what a node's drawer shows. */
const REFRESH_ON = new Set(['node.updated', 'atom.updated', 'usage.recorded', 'task.updated'])

const mock = (id: string): NodeState => ({ status: 'ready', node: mapNode(mockNode(id)) })

/** One graph node with its chat session, atoms, usage and task — the per-node drawer's
 *  data (GET /api/graph/nodes/{id}). Served app: loading, then ready; a node that does not
 *  exist is 'missing' — never a sample node; it refreshes on node/atom/usage events, and a
 *  failed refresh keeps what is shown. Vite dev / tests: the mock, synchronously. */
export function useNode(nodeId: string | null | undefined): NodeState & { reload: () => void } {
  const [state, setState] = useState<NodeState>(() =>
    LIVE ? { status: 'loading' } : nodeId ? mock(nodeId) : { status: 'loading' },
  )
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!LIVE) {
      setState(nodeId ? mock(nodeId) : { status: 'loading' })
      return
    }
    if (!nodeId) {
      setState({ status: 'missing' })
      return
    }
    let alive = true
    setState((prev) => (prev.status === 'ready' && prev.node.id === nodeId ? prev : { status: 'loading' }))
    const load = (): void => {
      fetchNode(nodeId)
        .then((node) => {
          if (alive) setState({ status: 'ready', node })
        })
        .catch((err: unknown) => {
          if (!alive) return
          if (err instanceof ApiError && err.status === 404) {
            setState({ status: 'missing' })
            return
          }
          // a failed refresh keeps what is shown; only a first load turns into an error
          setState((prev) =>
            prev.status === 'ready'
              ? prev
              : { status: 'error', message: err instanceof Error ? err.message : 'Could not load this node' },
          )
        })
    }
    load()
    const unsubscribe = subscribeEvents((e) => {
      if (REFRESH_ON.has(e.type)) load()
    }, ['node', 'atom', 'usage', 'task'])
    return () => {
      alive = false
      unsubscribe()
    }
  }, [nodeId, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload }
}
