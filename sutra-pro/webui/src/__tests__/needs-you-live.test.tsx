import { act, renderHook, waitFor } from '@testing-library/react'
import { useNeedsYouCount } from '../hooks/useAttention'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'

/** The Attention badge follows the open questions: GET /api/needs-you is read once for every part of the page that shows the count, and
 *  again on the stream frames that can change it (needs_you.changed, chat.message, server.resync). Every fetch is the harness's exact
 *  `METHOD /path` table, so an extra or changed URL is red. */

const rows = (n: number): object[] => Array.from({ length: n }, (_, i) => ({ message_id: i + 1, session_id: 'cs_org', kind: 'question', text: `Question ${i + 1}` }))
/** The count holds the questions of a closed app too (GET /api/heads-up), which is a feed of its own: here nobody was cut off. */
const HEADS = { 'GET /api/heads-up': [] }
const all = (net: Harness): string[] => net.calls().map((c) => `${c.method} ${c.url}`)
const reads = (net: Harness): string[] => all(net).filter((c) => c !== 'GET /api/heads-up')

let net: Harness
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  expect(stray).toEqual([])
})

describe('useNeedsYouCount follows the stream', () => {
  it('drops when a question is answered, on needs_you.changed', async () => {
    let open = 3
    net = routeFetch({ ...HEADS, 'GET /api/needs-you': () => rows(open) })
    const { result } = renderHook(() => useNeedsYouCount())
    await waitFor(() => expect(result.current).toBe(3))

    open = 2
    act(() => net.emit('needs_you.changed', {}))
    await waitFor(() => expect(result.current).toBe(2))
    expect(reads(net)).toEqual(['GET /api/needs-you', 'GET /api/needs-you'])
    expect(net.streams()).toEqual(['/api/events'])
  })

  it('rises when a new question arrives, on chat.message', async () => {
    let open = 1
    net = routeFetch({ ...HEADS, 'GET /api/needs-you': () => rows(open) })
    const { result } = renderHook(() => useNeedsYouCount())
    await waitFor(() => expect(result.current).toBe(1))

    open = 4
    act(() => net.emit('chat.message', { session_id: 'cs_org' }))
    await waitFor(() => expect(result.current).toBe(4))
    expect(reads(net)).toEqual(['GET /api/needs-you', 'GET /api/needs-you'])
  })

  it('reads again on server.resync, and on no other frame', async () => {
    let open = 1
    net = routeFetch({ ...HEADS, 'GET /api/needs-you': () => rows(open) })
    const { result } = renderHook(() => useNeedsYouCount())
    await waitFor(() => expect(result.current).toBe(1))

    open = 0
    act(() => net.emit('project.created', {})) // another topic: the page asks for no such frame
    act(() => net.emit('usage.recorded', {}))
    act(() => net.emit('chat.partial', {})) // a streamed token is not a new question
    await act(async () => {})
    expect(result.current).toBe(1)
    expect(reads(net)).toEqual(['GET /api/needs-you'])

    act(() => net.emit('server.resync', {}))
    await waitFor(() => expect(result.current).toBe(0))
    expect(reads(net)).toEqual(['GET /api/needs-you', 'GET /api/needs-you'])
  })

  it('keeps the last number when a refresh fails', async () => {
    let fail = false
    net = routeFetch({ ...HEADS, 'GET /api/needs-you': () => (fail ? errorEnvelope(500, 'internal', 'down') : rows(2)) })
    const { result } = renderHook(() => useNeedsYouCount())
    await waitFor(() => expect(result.current).toBe(2))

    fail = true
    act(() => net.emit('needs_you.changed', {}))
    await waitFor(() => expect(reads(net)).toHaveLength(2))
    await act(async () => {})
    expect(result.current).toBe(2)
  })

  it('has at most one read in flight: frames that arrive meanwhile earn exactly one more read', async () => {
    const release: Array<(n: number) => void> = []
    net = routeFetch({
      ...HEADS,
      'GET /api/needs-you': () => new Promise<object[]>((resolve) => release.push((n) => resolve(rows(n)))),
    })
    const { result } = renderHook(() => useNeedsYouCount())
    await waitFor(() => expect(release).toHaveLength(1))

    act(() => net.emit('needs_you.changed', {}))
    act(() => net.emit('chat.message', {}))
    act(() => net.emit('server.resync', {}))
    await act(async () => {})
    expect(reads(net)).toEqual(['GET /api/needs-you']) // still the first read: nothing started a second one

    await act(async () => release[0](1))
    await waitFor(() => expect(release).toHaveLength(2)) // the frames that came meanwhile: one more read, not three
    await act(async () => release[1](5))
    await waitFor(() => expect(result.current).toBe(5))
    expect(reads(net)).toEqual(['GET /api/needs-you', 'GET /api/needs-you'])
  })

  it('is one read and one stream for every part of the page that shows it', async () => {
    net = routeFetch({ ...HEADS, 'GET /api/needs-you': () => rows(2) })
    const sidebar = renderHook(() => useNeedsYouCount())
    const header = renderHook(() => useNeedsYouCount())
    await waitFor(() => expect(sidebar.result.current).toBe(2))
    expect(header.result.current).toBe(2)
    expect(all(net).sort()).toEqual(['GET /api/heads-up', 'GET /api/needs-you'])
    expect(net.streams()).toEqual(['/api/events'])
  })

  it('starts from 0 again once nothing shows it: no stale number from an earlier mount', async () => {
    let open = 3
    net = routeFetch({ ...HEADS, 'GET /api/needs-you': () => rows(open) })
    const first = renderHook(() => useNeedsYouCount())
    await waitFor(() => expect(first.result.current).toBe(3))
    first.unmount()

    open = 1
    const second = renderHook(() => useNeedsYouCount())
    expect(second.result.current).toBe(0)
    await waitFor(() => expect(second.result.current).toBe(1))
  })
})
