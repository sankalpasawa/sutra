/** The dead-token replay — api/client.ts request(): a 401 `bad_token` is healed (api/tabHeal.ts) and the write is
 *  sent AGAIN with the fresh token.
 *
 *  Why it needs its own test: the launch token is random per launch and never on disk (D81), so a server restart
 *  kills the token of every tab still open. Reads need no token and the SSE stream reconnects, so the page looks
 *  healthy — and every WRITE is refused with 401 `bad_token`. tab-heal.test.ts proves the healer in isolation
 *  (parse, guard, same-token-is-no-cure); nothing proved that the client actually calls it and repeats the write.
 *  Break the replay and every save in the app fails silently after a restart.
 *
 *  Nothing here touches a server: fetch is stubbed, and the only write paths used are settings writes. */
import type { ApiError as ApiErrorType } from '../api/client'

// the client keeps the tab's token and tabHeal keeps its one-heal-per-window guard, both at module level: every test loads fresh copies
let ApiError: typeof import('../api/client').ApiError
let api: typeof import('../api/client').api
let saveWorkdir: typeof import('../api/workdir').saveWorkdir

/** The new server's refusal of a token the old server minted (401 bad_token; the launch token is the one sutra_app/webhost/boot.py injects). */
const BAD_TOKEN = { error: { code: 'bad_token', message: 'that key is not this launch’s key' } }

/** A page as FastAPI serves it, boot block and all (boot.py injects <script id="sutra-boot">). */
const bootPage = (token: string): string =>
  `<!doctype html><html><head><script type="application/json" id="sutra-boot">${JSON.stringify({
    page: 'webui',
    token,
    version: '0.12.0',
  })}</script></head><body></body></html>`

interface Seen {
  method: string
  url: string
  body: unknown
  /** the X-Sutra-Token this request carried, null when it carried none. */
  token: string | null
  accept: string | null
}

interface ServerOpts {
  /** the token the page's boot block hands back on a re-read; null = no boot block (the give-up path). */
  pageToken: string | null
  /** the status of the page re-read (default 200). */
  pageStatus?: number
  /** what the replayed write answers. */
  replay?: unknown
  replayStatus?: number
  /** the refusal of the FIRST attempt (default: the 401 bad_token). */
  firstRefusal?: { status: number; json: unknown }
}

/** A server that has just restarted: it refuses the token this tab holds right now and accepts any other, and serves
 *  the page itself at "/" (jsdom's location). Every request is recorded. */
function restartedServer(opts: ServerOpts): { seen: Seen[]; dead: string } {
  const seen: Seen[] = []
  const dead = api.token // whatever this tab holds at this point in the run
  const refusal = opts.firstRefusal ?? { status: 401, json: BAD_TOKEN }
  const f = vi.fn(async function (this: unknown, url: string, init: RequestInit = {}) {
    // as a browser does: `fetch` belongs to the window, and is refused as a function of anything else
    if (this !== undefined && this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation")
    const headers = new Headers(init.headers)
    const method = (init.method ?? 'GET').toUpperCase()
    seen.push({
      method,
      url,
      body: init.body == null ? undefined : JSON.parse(String(init.body)),
      token: headers.get('X-Sutra-Token'),
      accept: headers.get('Accept'),
    })
    if (url === '/') {
      const status = opts.pageStatus ?? 200
      return { ok: status === 200, status, text: async () => (opts.pageToken ? bootPage(opts.pageToken) : '<html>no boot block</html>') }
    }
    if (headers.get('X-Sutra-Token') === dead) return { ok: false, status: refusal.status, json: async () => refusal.json }
    const status = opts.replayStatus ?? 200
    return { ok: status >= 200 && status < 300, status, json: async () => opts.replay }
  })
  vi.stubGlobal('fetch', f)
  return { seen, dead }
}

async function caught(p: Promise<unknown>): Promise<ApiErrorType> {
  try {
    await p
  } catch (err) {
    if (err instanceof ApiError) return err
    throw err
  }
  throw new Error('the call did not fail')
}

const WORKDIR_OK = { path: '~/Work/atlas', usable: true, problem: null, access: 'edit', preview: null, instructions: null }

beforeEach(async () => {
  vi.resetModules()
  ;({ ApiError, api } = await import('../api/client'))
  ;({ saveWorkdir } = await import('../api/workdir'))
})
afterEach(() => vi.unstubAllGlobals())

describe('a write that outlives a server restart', () => {
  it('replays the refused write, byte for byte, with the token from a fresh boot block', async () => {
    const FRESH = 'fresh-token-after-restart'
    const srv = restartedServer({ pageToken: FRESH, replay: WORKDIR_OK })

    // the caller never sees the refusal: it gets the answer of the second attempt, mapped
    const saved = await saveWorkdir('  ~/Work/atlas ')
    expect(saved).toMatchObject({ path: '~/Work/atlas', usable: true, access: 'edit' })

    expect(srv.seen).toHaveLength(3)
    // 1 — the write, with the token the restart killed
    expect(srv.seen[0]).toMatchObject({ method: 'PUT', url: '/api/connectors/workdir', body: { path: '~/Work/atlas' }, token: srv.dead })
    // 2 — the page's own path, re-read as HTML and NEVER carrying the dead token
    expect(srv.seen[1]).toMatchObject({ method: 'GET', url: '/', accept: 'text/html', body: undefined })
    expect(srv.seen[1].token).toBeNull()
    // 3 — the SAME write again: same method, same path, same body, the fresh token
    expect(srv.seen[2]).toMatchObject({ method: 'PUT', url: '/api/connectors/workdir', body: { path: '~/Work/atlas' }, token: FRESH })

    // and the tab keeps the fresh token, so the next write needs no heal
    expect(api.token).toBe(FRESH)
  })

  it('keeps the fresh token for later writes: the next write heals nothing', async () => {
    const FRESH = 'second-fresh-token-xyz'
    const first = restartedServer({ pageToken: FRESH, replay: WORKDIR_OK })
    await saveWorkdir('~/Work/atlas')
    expect(first.seen).toHaveLength(3)
    vi.unstubAllGlobals()

    // the same server, still happy with FRESH: one request, no page re-read
    const again = restartedServer({ pageToken: 'never-used-token-aaaa', replay: WORKDIR_OK })
    expect(again.dead).toBe(FRESH)
    const seen: Seen[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const headers = new Headers(init.headers)
        seen.push({
          method: (init.method ?? 'GET').toUpperCase(),
          url,
          body: init.body == null ? undefined : JSON.parse(String(init.body)),
          token: headers.get('X-Sutra-Token'),
          accept: headers.get('Accept'),
        })
        return { ok: true, status: 200, json: async () => WORKDIR_OK }
      }),
    )
    await saveWorkdir('~/Work/atlas')
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual(['PUT /api/connectors/workdir'])
    expect(seen[0].token).toBe(FRESH)
  })

  it('gives up when the page hands back no fresh token: the 401 is thrown and the write is never repeated', async () => {
    const srv = restartedServer({ pageToken: null })
    const err = await caught(api.put('/api/limits', { guard_enabled: true }))

    expect(err.status).toBe(401)
    expect(err.code).toBe('bad_token')
    expect(err.message).toBe('This window was opened without its access token. Reload it from the app.')
    // the write was sent once, the page read once, and nothing after it
    expect(srv.seen.map((s) => `${s.method} ${s.url}`)).toEqual(['PUT /api/limits', 'GET /'])
    // the dead token is left exactly as it was: the same token again is no cure
    expect(api.token).toBe(srv.dead)
  })

  it('gives up when the page itself cannot be read', async () => {
    const srv = restartedServer({ pageToken: 'would-have-worked-fine', pageStatus: 503 })
    const err = await caught(api.post('/api/limits/continue'))
    expect(err.code).toBe('bad_token')
    expect(srv.seen.map((s) => `${s.method} ${s.url}`)).toEqual(['POST /api/limits/continue', 'GET /'])
    expect(api.token).toBe(srv.dead)
  })

  it('never heals a refusal that is not the dead token: no page read, no replay', async () => {
    const srv = restartedServer({
      pageToken: 'fresh-but-not-wanted-here',
      firstRefusal: { status: 422, json: { error: { code: 'bad_folder', message: 'That folder cannot be used' } } },
    })
    const err = await caught(saveWorkdir('/'))
    expect(err.status).toBe(422)
    expect(err.code).toBe('bad_folder')
    expect(srv.seen.map((s) => `${s.method} ${s.url}`)).toEqual(['PUT /api/connectors/workdir'])
  })

  it('surfaces the replay’s own refusal, not the stale 401', async () => {
    const srv = restartedServer({
      pageToken: 'fresh-token-for-the-replay',
      replayStatus: 422,
      replay: { error: { code: 'bad_folder', message: 'That folder cannot be used' } },
    })
    const err = await caught(saveWorkdir('~/nope'))
    expect(err.status).toBe(422)
    expect(err.code).toBe('bad_folder')
    expect(srv.seen).toHaveLength(3)
  })

  const FRESH = 'fresh-token-after-restart'
  const refusal = (): Response => new Response(JSON.stringify(BAD_TOKEN), { status: 401 })

  it.each<[string, () => Promise<unknown>]>([
    ['a new project', async () => (await import('../api/newProject')).createTeam({ name: 'Pulse' })],
    ['a file of a project', async () => (await import('../api/newProject')).addProjectFile('pulse', 'a.md', 'YQ==')],
    ['a new recipe', async () => (await import('../api/recipes')).createRecipe({ title: 'Menu', body: {} as never, note: '' })],
    ['a change of a recipe', async () => (await import('../api/recipes')).updateRecipe('rcp_0123456789ab', { title: 'Menu', body: {} as never, note: '' })],
    ['a run saved as a recipe', async () => (await import('../api/recipes')).saveAsRecipe('prj_1')],
    ['a file opened from the Library', async () => expect(await (await import('../api/catalog')).openArtifactFile('web', 'a.md', 'j2-1')).toEqual({ ok: true, error: '' })],
    ['the folder of a result', async () => expect(await (await import('../api/teamResult')).showRunOutputFolder('web', 'rr-1')).toEqual({ ok: true, error: '' })],
    ['the text of a file', async () => (await import('../api/teamResult')).fetchFileText('web', 'a.md')],
    ['the text of a result', async () => (await import('../api/catalog')).fetchArtifactText('web', 'a.md', 'j2-1')],
    ['the zip for support', async () => (await import('../api/download')).fetchDiagnostics()],
  ])('%s is refused with the old token once, and taken with the new one, once', async (_what, ask) => {
    const dead = api.token
    const tokens: Array<string | null> = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (url === '/') return new Response(bootPage(FRESH))
      tokens.push(new Headers(init.headers).get('X-Sutra-Token'))
      return tokens.at(-1) === dead ? refusal() : new Response('{"ok":true}')
    })
    await ask()
    expect(tokens).toEqual([dead, FRESH])
  })

  it('a call whose refusal comes after another one fetched the new token goes again with that token', async () => {
    const dead = api.token
    let late = (_: Response): void => undefined
    const seen: string[] = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      const old = new Headers(init.headers).get('X-Sutra-Token') === dead
      seen.push(url === '/' ? 'page' : `${url} ${old ? 'old' : 'new'}`)
      if (url === '/') return Promise.resolve(new Response(bootPage(FRESH)))
      if (url === '/b' && old) return new Promise<Response>((done) => (late = done))
      return Promise.resolve(old ? refusal() : new Response('{}'))
    })
    const b = api.post('/b', {})
    await api.post('/a', {})
    late(refusal())
    await b
    expect(seen).toEqual(['/b old', '/a old', 'page', '/a new', '/b new'])
  })
})
