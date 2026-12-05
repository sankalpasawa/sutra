/** useUnseenMessages: the dots come from GET /api/chats and the `chat.message` stream, and from nothing else.
 *  With the server silent or failing there are no dots (never a made-up one). Exact URLs; no write endpoint is touched. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { sessionWire } from '../test/fixtures/chatWire'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

import { useUnseenMessages } from '../hooks/useUnseenMessages'

let h: Harness
afterEach(() => {
  h?.restore()
  expect(h?.unmatched() ?? []).toEqual([])
})

const CHATS = [
  sessionWire({ id: 'cs_web', node_id: 'web', kind: 'department', title: 'Web', last_message_id: 4 }),
  sessionWire({ id: 'cs_quiet', node_id: 'quiet', kind: 'department', title: 'Quiet', last_message_id: 0 }),
]

describe('useUnseenMessages', () => {
  it('starts empty, seeds from GET /api/chats, and marks the session and its node', async () => {
    h = routeFetch({ 'GET /api/chats': CHATS })
    const { result } = renderHook(() => useUnseenMessages())
    expect(result.current.sessions.size).toBe(0)
    await waitFor(() => expect(Array.from(result.current.sessions)).toEqual(['cs_web']))
    expect(Array.from(result.current.nodes)).toEqual(['web'])
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/chats'])
    expect(h.streams()).toEqual(['/api/events?topics=chat%2Cserver'])
  })

  it('a failed read leaves no dots at all (no sample session)', async () => {
    h = routeFetch({ 'GET /api/chats': () => errorEnvelope(500, 'internal', 'down') })
    const { result } = renderHook(() => useUnseenMessages())
    await waitFor(() => expect(h.calls()).toHaveLength(1))
    await act(async () => {})
    expect(result.current.sessions.size).toBe(0)
    expect(result.current.nodes.size).toBe(0)
  })

  it('a chat.message from an agent adds a dot, the owner’s own line does not, and markSeen clears it', async () => {
    h = routeFetch({ 'GET /api/chats': CHATS })
    const { result } = renderHook(() => useUnseenMessages())
    await waitFor(() => expect(result.current.sessions.has('cs_web')).toBe(true))

    act(() => h.emit('chat.message', { session_id: 'cs_quiet', message: { id: 2, who: 'user' } }))
    expect(result.current.sessions.has('cs_quiet')).toBe(false)
    act(() => h.emit('chat.message', { session_id: 'cs_quiet', message: { id: 3, who: 'web' } }))
    expect(result.current.sessions.has('cs_quiet')).toBe(true)

    act(() => result.current.markSeen('cs_quiet'))
    expect(result.current.sessions.has('cs_quiet')).toBe(false)
    expect(result.current.sessions.has('cs_web')).toBe(true)
  })

  it('a resync re-reads GET /api/chats', async () => {
    h = routeFetch({ 'GET /api/chats': CHATS })
    renderHook(() => useUnseenMessages())
    await waitFor(() => expect(h.calls()).toHaveLength(1))
    act(() => h.emit('server.resync', {}))
    await waitFor(() => expect(h.calls().map((c) => c.url)).toEqual(['/api/chats', '/api/chats']))
  })
})
