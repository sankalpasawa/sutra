/** useNode: the per-node drawer's read. One path, the network: loading, then the node from
 *  GET /api/graph/nodes/{id}, an honest `missing` for a 404 and an `error` for any other failure.
 *  There is no sample node. fetch and the SSE stream are the exact-URL harness; nothing reaches a server. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorEnvelope, jsonResponse, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import type { NodeDetailWire } from '../api/node'

// the served flag, so the SSE stream (api/events.ts) really opens through the harness
vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

import { useNode } from '../hooks/useNode'

const wire = (id: string, label: string): NodeDetailWire => ({
  node: { id, kind: 'department', label, status: 'running', chat_session_id: null, dept_id: id, meta: {} },
  session: null,
  atoms: [],
  usage_total: {},
  task: null,
  archived_chats: [],
})

let h: Harness
afterEach(() => {
  h?.restore()
  expect(h?.unmatched() ?? []).toEqual([])
})

describe('useNode', () => {
  it('asks for exactly that node, is loading first, then ready with what the server sent', async () => {
    h = routeFetch({ 'GET /api/graph/nodes/web': wire('web', 'Web') })
    const { result } = renderHook(() => useNode('web'))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.status === 'ready' && result.current.node.title).toBe('Web')
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/graph/nodes/web'])
  })

  it('with no node id it is missing and asks for nothing (never a sample node)', async () => {
    h = routeFetch({})
    const { result } = renderHook(() => useNode(undefined))
    await waitFor(() => expect(result.current.status).toBe('missing'))
    expect(h.calls()).toEqual([])
  })

  it('a 404 is missing; any other failure is an error carrying the server’s words, never a sample', async () => {
    h = routeFetch({
      'GET /api/graph/nodes/gone': () => errorEnvelope(404, 'not_found', 'no such node'),
      'GET /api/graph/nodes/sick': () => errorEnvelope(500, 'internal', 'The graph could not be read.'),
    })
    const gone = renderHook(() => useNode('gone'))
    await waitFor(() => expect(gone.result.current.status).toBe('missing'))
    const sick = renderHook(() => useNode('sick'))
    await waitFor(() => expect(sick.result.current.status).toBe('error'))
    expect(sick.result.current.status === 'error' && sick.result.current.message).toBe('The graph could not be read.')
  })

  it('re-reads the same node when the stream says it changed, and keeps what is shown when that read fails', async () => {
    let title = 'Web'
    let fail = false
    h = routeFetch({ 'GET /api/graph/nodes/web': () => (fail ? errorEnvelope(500, 'internal', 'down') : jsonResponse(wire('web', title))) })
    const { result } = renderHook(() => useNode('web'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(h.streams()).toEqual(['/api/events?topics=node%2Catom%2Cusage%2Ctask'])

    title = 'Web (renamed)'
    act(() => h.emit('node.updated', { id: 'web' }))
    await waitFor(() => expect(result.current.status === 'ready' && result.current.node.title).toBe('Web (renamed)'))

    fail = true
    act(() => h.emit('atom.updated', { id: 'web' }))
    await waitFor(() => expect(h.calls()).toHaveLength(3))
    expect(result.current.status === 'ready' && result.current.node.title).toBe('Web (renamed)')
    // an event of another topic changes nothing
    act(() => h.emit('chat.message', {}))
    expect(h.calls()).toHaveLength(3)
  })
})
