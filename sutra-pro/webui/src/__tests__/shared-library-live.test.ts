import { renderHook, waitFor } from '@testing-library/react'
import {
  checkShare,
  fetchSharedStatus,
  mapShareCheck,
  mapShareSent,
  mapStatus,
  sendShare,
  syncSharedLibrary,
} from '../api/sharedLibrary'
import { useSharedLibrary } from '../hooks/useSharedLibrary'

/** GET /api/shared-library, shaped like shared_library.status (sutra_app/engine/shared_library.py). */
const STATUS = {
  schema: 'shared-library-status/1',
  connected: true,
  repo: 'github.com/acme/shared',
  last_synced: '2026-12-03T11:20:00Z',
  last_ok: '2026-12-03T11:20:00Z',
  commit: 'a1b2c3',
  error: '',
  counts: { taken: 4, shared: 1, refused: 1 },
  items: [
    { kind: 'template', key: 'brief/intro/launch/v2', name: 'Launch brief', version: 2, author: 'mina', state: 'taken' },
    { kind: 'program', key: 'program/csv', name: 'csv', state: 'refused', why: 'A link was found.' },
    { kind: 'x', key: 'bad', name: 'bad', state: 'nonsense' }, // an unknown state is dropped
  ],
}

describe('mapStatus', () => {
  it('maps the record and counts, dropping an item whose state the UI does not know', () => {
    const s = mapStatus(STATUS)
    expect(s.connected).toBe(true)
    expect(s.repo).toBe('github.com/acme/shared')
    expect(s.counts).toEqual({ taken: 4, shared: 1, refused: 1 })
    expect(s.items.map((i) => i.state)).toEqual(['taken', 'refused'])
    expect(s.items[0]).toMatchObject({ name: 'Launch brief', version: 2, author: 'mina' })
  })

  it('reads a not-connected record as nothing to show', () => {
    const s = mapStatus({ connected: false, error: '', items: [], counts: {} })
    expect(s.connected).toBe(false)
    expect(s.items).toEqual([])
  })
})

describe('mapShareCheck / mapShareSent', () => {
  const CHECK = {
    ok: false,
    kind: 'program',
    name: 'csv-tidy',
    version: 1,
    digest: 'deadbeef',
    already: null,
    left_out: ['secrets.env'],
    files: [{ path: 'main.py', bytes: 2600 }, { nope: true }],
    findings: [{ file: 'main.py', line: 12, words: 'A link was found.' }, { words: 'A key was found.' }],
    refusal: 'The cleaning check refused it.',
  }

  it('reads what a share would send, keeping only files with a path and findings with words', () => {
    const seen = mapShareCheck(CHECK)
    expect(seen.ok).toBe(false)
    expect(seen.files).toEqual([{ path: 'main.py', bytes: 2600, text: null }])
    expect(seen.leftOut).toEqual(['secrets.env'])
    expect(seen.findings).toEqual([
      { file: 'main.py', line: 12, words: 'A link was found.' },
      { file: '', line: null, words: 'A key was found.' },
    ])
    expect(seen.digest).toBe('deadbeef')
  })

  it('reads the sent answer: the pull request and that nothing merges from here', () => {
    const got = mapShareSent({ ...CHECK, ok: true, branch: 'share/program-csv-v1', pr: 'https://github.com/acme/shared/pull/7', note: '' })
    expect(got).toMatchObject({ ok: true, branch: 'share/program-csv-v1', pr: 'https://github.com/acme/shared/pull/7' })
    expect(got.seen.name).toBe('csv-tidy')
  })
})

describe('the routes (fetch stubbed: nothing reaches a server)', () => {
  afterEach(() => vi.unstubAllGlobals())
  function stubFetch(status = 200, body: unknown = {}) {
    const f = vi.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }
  const call = (f: ReturnType<typeof vi.fn>, i = 0) => {
    const [url, init] = f.mock.calls[i] as [string, RequestInit & { headers: Record<string, string> }]
    return { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined }
  }

  it('reads the status with the team on the query', async () => {
    const f = stubFetch(200, STATUS)
    const s = await fetchSharedStatus('web')
    expect(call(f).url).toBe('/api/shared-library?dept=web')
    expect(s.counts.taken).toBe(4)
  })

  it('syncs with the token, at /sync', async () => {
    const f = stubFetch(200, STATUS)
    await syncSharedLibrary('web')
    expect(call(f)).toMatchObject({ url: '/api/shared-library/sync?dept=web', method: 'POST' })
  })

  it('checks a share, then sends it with the digest that check answered', async () => {
    const f = stubFetch(200, { ok: true, kind: 'program', name: 'csv', version: 1, digest: 'd1', files: [], left_out: [], findings: [] })
    const ref = { kind: 'program', run: 'j2-1', type: 'csv' } as const
    const seen = await checkShare('web', ref)
    expect(call(f)).toMatchObject({ url: '/api/shared-library/share/check?dept=web', method: 'POST', body: ref })
    expect(seen.digest).toBe('d1')
    await sendShare('web', ref, seen.digest)
    expect(call(f, 1)).toMatchObject({ url: '/api/shared-library/share?dept=web', method: 'POST', body: { ...ref, digest: 'd1' } })
  })
})

it('D880: reads what the runs of this computer sent when they ended, and whether they do', () => {
  const run = { run: 'j2-made-up', at: '2026-12-24T16:05:00', ok: true, pr: 'https://github.com/acme/shared/pull/9', branch: 'share/run-j2-made-up', note: '', refusal: '', sent: [{ kind: 'template', name: 'A', version: 1 }, { kind: 'run-template', name: 'B', version: 1 }], skipped: [{ kind: 'template', name: 'C', why: 'x' }] }
  const s = mapStatus({ ...STATUS, after_run: true, sent: [run] })
  expect(s.afterRun).toBe(true)
  expect(s.sent).toMatchObject([{ ok: true, sent: [{ name: 'A', version: 1 }, {}], skipped: 1, pr: run.pr, byHand: false }])
  expect(mapStatus(STATUS).afterRun).toBe(false)
})

describe('useSharedLibrary in the served app', () => {
  afterEach(() => vi.unstubAllGlobals())
  function stubFetch(body: unknown) {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body })
    vi.stubGlobal('fetch', f)
    return f
  }

  it('loads, then holds the real status (never a sample)', async () => {
    stubFetch(STATUS)
    const { result } = renderHook(() => useSharedLibrary('web'))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    if (result.current.status === 'ready') expect(result.current.data.repo).toBe('github.com/acme/shared')
  })

  it('replaces the status when Sync answers', async () => {
    stubFetch(STATUS)
    const { result } = renderHook(() => useSharedLibrary('web'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    stubFetch({ ...STATUS, counts: { taken: 5, shared: 0, refused: 0 }, commit: 'zzz' })
    await result.current.sync()
    await waitFor(() => {
      if (result.current.status === 'ready') expect(result.current.data.counts.taken).toBe(5)
    })
  })
})
