import { act, renderHook, waitFor } from '@testing-library/react'
import { useFileContent } from '../hooks/useFileContent'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'

/** GET /api/teams/{dept}/files/{fid}/content (D515): the one path is the network. Idle until there is a file, loading while the
 *  team resolves, then the server's own text or its own refusal; never a sample text in their place. */
const FILE = { id: 'pf_000000000001', name: 'notes.md' }
const URL = `/api/teams/pulse/files/${FILE.id}/content`
const WIRE = { id: FILE.id, name: FILE.name, kind: 'text', size: 21, text: 'Real text of the file.', chars: 21, truncated: false, max_bytes: 1000000 }

let net: Harness | undefined
afterEach(() => net?.restore())

describe('useFileContent', () => {
  it('reads the file from its own route and hands back what the server sent', async () => {
    net = routeFetch({ [`GET ${URL}`]: WIRE })
    const { result } = renderHook(() => useFileContent('pulse', FILE))
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    expect(result.current.state).toEqual({
      status: 'ready',
      data: { id: FILE.id, name: FILE.name, kind: 'text', size: 21, text: 'Real text of the file.', chars: 21, truncated: false, maxBytes: 1000000 },
    })
    expect(net.calls()).toEqual([{ method: 'GET', url: URL }])
  })

  it('is loading, not a sample, while the file is read', () => {
    net = routeFetch({ [`GET ${URL}`]: () => new Promise<never>(() => {}) })
    const { result } = renderHook(() => useFileContent('pulse', FILE))
    expect(result.current.state).toEqual({ status: 'loading' })
  })

  it('is loading while the team is still being resolved, and asks for nothing yet', () => {
    net = routeFetch({})
    const { result } = renderHook(() => useFileContent(null, FILE))
    expect(result.current.state).toEqual({ status: 'loading' })
    expect(net.calls()).toEqual([])
  })

  it('stays idle, with no request, for a row the server would refuse anyway', () => {
    net = routeFetch({})
    const { result } = renderHook(() => useFileContent('pulse', FILE, false))
    expect(result.current.state).toEqual({ status: 'idle' })
    expect(net.calls()).toEqual([])
  })

  it('says the server\'s own sentence when the file is refused, and Try again reads it again', async () => {
    let reads = 0
    net = routeFetch({
      [`GET ${URL}`]: () => (reads += 1) === 1 ? errorEnvelope(422, 'unreadable', 'That file is a picture, so it has no text to show.') : WIRE,
    })
    const { result } = renderHook(() => useFileContent('pulse', FILE))
    await waitFor(() => expect(result.current.state).toEqual({ status: 'error', message: 'That file is a picture, so it has no text to show.' }))
    act(() => result.current.reload())
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    expect(reads).toBe(2)
  })
})
