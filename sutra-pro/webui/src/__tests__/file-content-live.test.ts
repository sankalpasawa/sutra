/** D515 — GET /api/teams/{dept}/files/{fid}/content: the one place a project file's text comes from.
 *
 *  The endpoint is a READ (no token needed, no model quota, nothing stored). The client names the
 *  project's own row id; a path is never sent, and the server builds and checks the path itself
 *  (ProjectFiles.content, guarded like the Vault's reader, D512). These exercise the app's own
 *  fetcher and mapper with a stubbed fetch — nothing reaches a server. */
import { fetchFileContent, mapFileContent } from '../api/projectContext'
import { ApiError } from '../api/client'

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let calls: Array<{ method: string; url: string; body: unknown }> = []

beforeEach(() => {
  calls = []
})
afterEach(() => vi.unstubAllGlobals())

function stub(answer: (url: string) => Response): void {
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(String(init.body)) : undefined })
    return Promise.resolve(answer(url))
  })
}

const BODY = {
  id: 'pf_0123456789ab',
  name: 'brief.md',
  kind: 'text',
  size: 2048,
  text: '# Brief\n\nOne screen.',
  chars: 20,
  truncated: false,
  max_bytes: 1_000_000,
}

describe('fetchFileContent', () => {
  it('asks the exact method and path, with no body, and maps what comes back', async () => {
    stub(() => json(200, BODY))
    const got = await fetchFileContent('pulse', 'pf_0123456789ab')

    expect(calls).toEqual([{ method: 'GET', url: '/api/teams/pulse/files/pf_0123456789ab/content', body: undefined }])
    expect(got).toEqual({
      id: 'pf_0123456789ab',
      name: 'brief.md',
      kind: 'text',
      size: 2048,
      text: '# Brief\n\nOne screen.',
      chars: 20,
      truncated: false,
      maxBytes: 1_000_000,
    })
  })

  it('encodes the team and the row id into the path rather than letting either shape it', async () => {
    stub(() => json(200, BODY))
    await fetchFileContent('a team/../x', 'pf_0000 0000')
    expect(calls[0].url).toBe('/api/teams/a%20team%2F..%2Fx/files/pf_0000%200000/content')
  })

  it('keeps the server’s own refusal — the 404 that a missing file, a dot-name and a credential name share', async () => {
    stub(() => json(404, { error: { code: 'not_found', message: 'that file was not found', details: {} } }))
    const failed = await fetchFileContent('pulse', 'pf_0123456789ab').catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(ApiError)
    expect((failed as ApiError).status).toBe(404)
    expect((failed as ApiError).code).toBe('not_found')
    expect((failed as ApiError).message).toBe('that file was not found')
  })

  it('keeps the sentence for an image or a PDF, which is a refusal and not an empty file', async () => {
    stub(() =>
      json(422, {
        error: { code: 'validation', message: 'Sutra keeps brand.pdf for reference and does not read its text.', details: {} },
      }),
    )
    const failed = (await fetchFileContent('pulse', 'pf_0123456789ab').catch((e: unknown) => e)) as ApiError
    expect([failed.status, failed.code]).toEqual([422, 'validation'])
    expect(failed.message).toMatch(/for reference/)
  })
})

describe('mapFileContent', () => {
  it('takes a cut answer as cut', () => {
    expect(mapFileContent({ ...BODY, truncated: true, chars: 1_000_000 })).toMatchObject({ truncated: true, chars: 1_000_000 })
  })

  it('never invents text: an empty file maps to an empty string, not to a note', () => {
    expect(mapFileContent({ ...BODY, text: '', chars: 0 })).toMatchObject({ text: '', chars: 0 })
  })
})
