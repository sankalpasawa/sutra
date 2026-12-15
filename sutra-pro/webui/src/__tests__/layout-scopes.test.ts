import config from '../../scripts/layout/config.mjs'
import { loadScope, scopedRead } from '../../scripts/layout/fixture-server.mjs'
import { fetchPlanFailure, fetchRunPromises, findStartedProject, mapStartAccepted, mapTeamMade, runPromiseLines } from '../api/newProject'

// The webui has no @types/node, so the Node built-ins are loaded untyped (as the other layout tests do).
/* eslint-disable @typescript-eslint/no-explicit-any */
const load = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readdirSync } = await load('node:fs')
const { join } = await load('node:path')
const { cwd } = await load('node:process')

/** The scopes of the layout audit (src/test/fixtures/layout-scopes, scripts/layout/steps.mjs): the answers to the two writes the New project box makes and the reads
 *  that differ after them. The audit draws the confirmation from THESE answers, so they must be the ones the app understands and the URLs it really asks. */

const dir = join(cwd(), 'src', 'test', 'fixtures', config.scopeDir)
const scoped = config.interactions.filter((it) => it.scopes?.length)
const scope = (...names: string[]) => loadScope(dir, names)

/** `fetch` answered from a scope's reads, as the fixture server would: an unrecorded URL is a 404, so a URL the app asks that no scope holds fails the call. */
function answerFrom(reads: Map<string, unknown>): string[] {
  const asked: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      asked.push(url)
      const body = scopedRead(reads, url)
      return body === undefined ? { ok: false, status: 404, json: async () => ({}) } : { ok: true, status: 200, json: async () => body }
    }),
  )
  return asked
}
afterEach(() => vi.unstubAllGlobals())

describe('the scope files', () => {
  it('every scope an interaction names exists and is well formed, and no file is left that no interaction names', () => {
    const named = new Set<string>()
    for (const it of scoped) {
      expect(() => loadScope(dir, it.scopes!), it.name).not.toThrow()
      for (const n of it.scopes!) named.add(n)
    }
    const files = readdirSync(dir).filter((f: string) => f.endsWith('.json')).map((f: string) => f.slice(0, -'.json'.length))
    expect([...named].sort()).toEqual(files.sort())
  })

  it('allow exactly the two writes Create makes, and no other: POST /api/teams and POST /api/projects', () => {
    const keys = new Set<string>()
    for (const it of scoped) for (const k of scope(...it.scopes!).writes.keys()) keys.add(k)
    expect([...keys].sort()).toEqual(['POST /api/projects', 'POST /api/teams'])
  })

  it('a project made with a request is answered both writes; one made with none, only the team', () => {
    const writes = (name: string) => [...scope(...scoped.find((it) => it.name === name)!.scopes!).writes.keys()].sort()
    expect(writes('made: request sent and the plan is being drafted')).toEqual(['POST /api/projects', 'POST /api/teams'])
    expect(writes('made: the project is found')).toEqual(['POST /api/projects', 'POST /api/teams'])
    expect(writes('made: the plan could not be made')).toEqual(['POST /api/projects', 'POST /api/teams'])
    expect(writes('made: no first request')).toEqual(['POST /api/teams'])
  })
})

describe('how the run uses a scope', () => {
  it('run.mjs sets the scope of a page before it and clears it in a finally after it, whatever became of the page; and permits writes only from the scope', async () => {
    const run: string = (await load('node:fs')).readFileSync(join(cwd(), 'scripts', 'layout', 'run.mjs'), 'utf8')
    expect(run).toMatch(/const scope = fixtureServer && spec\.scopes\.length \? loadScope\(scopesDir, spec\.scopes\) : null/)
    expect(run).toMatch(/fixtureServer\?\.scope\(scope\)[\s\S]*try \{[\s\S]*allowWrites: scope \? \[\.\.\.scope\.writes\.keys\(\)\] : \[\][\s\S]*\} finally \{\s*fixtureServer\?\.scope\(null\)/)
    expect(run).toMatch(/for \(const f of unmadeWrites\(scope \? scope\.writes\.keys\(\) : \[\], log\.allowed\)\) found\.push\(\{ \.\.\.f, route \}\)/)
  })

  it('cdp.mjs clears the guard permit when a page has been measured, even when the page failed', async () => {
    const cdp: string = (await load('node:fs')).readFileSync(join(cwd(), 'scripts', 'layout', 'cdp.mjs'), 'utf8')
    expect(cdp).toMatch(/tab\.guard\.permit\(allowWrites\)\s*try \{[\s\S]*\} finally \{\s*tab\.guard\.permit\(\[\]\)/)
  })
})

describe('what the app makes of the answers', () => {
  const made = scope('new-project-made', 'new-project-sent')

  it('POST /api/teams answers the team the card names, in the folder it shows, and POST /api/projects the line the plan is waited for on', () => {
    expect(mapTeamMade(made.writes.get('POST /api/teams')!.body, 'Pilates studio')).toEqual({ id: 'pilates-studio', name: 'Pilates studio', folder: '~/Documents/Sutra Pro/Pilates studio', access: 'edit' })
    expect(made.writes.get('POST /api/teams')!.status).toBe(201)
    expect(mapStartAccepted(made.writes.get('POST /api/projects')!.body)).toEqual({ duplicate: false, turn: 'started', messageId: 7 })
    expect(made.writes.get('POST /api/projects')!.status).toBe(202)
  })

  it('the settings of the made team are read at the URL the app asks, and give the three promises the card lists', async () => {
    const asked = answerFrom(made.reads)
    const promises = await fetchRunPromises('pilates-studio')
    expect(asked).toEqual(['/api/engine/settings?dept=pilates-studio'])
    expect(runPromiseLines(promises, null)).toEqual([
      'A run stays inside $20 (API price) and asks you before it goes over.',
      'When the team needs a decision or hits a limit, it asks you in Attention and waits.',
      'Emails Sutra writes are drafts: nothing is sent. A program a team builds asks you before it sends anything.',
    ])
  })

  it('while the plan is drafted no project exists and its line has not failed; once found, the project is the one the card opens', async () => {
    let asked = answerFrom(made.reads)
    expect(await findStartedProject('client-made-up-by-the-page')).toBeNull()
    expect(await fetchPlanFailure(7)).toBeNull()
    expect(asked).toEqual(['/api/projects?client_id=client-made-up-by-the-page', '/api/chats/cs_org/messages?after=6&limit=200'])
    asked = answerFrom(scope('new-project-made', 'new-project-sent', 'new-project-found').reads)
    expect(await findStartedProject('client-made-up-by-the-page')).toBe('prj_5a6b7c8d9e0f')
    expect(asked).toEqual(['/api/projects?client_id=client-made-up-by-the-page'])
  })

  it('a plan that could not be made is the owner line turned error and the server sentence after it', async () => {
    answerFrom(scope('new-project-made', 'new-project-sent', 'new-project-failed').reads)
    expect(await fetchPlanFailure(7)).toBe('The planner could not read the folder, so no plan was made')
    expect(await findStartedProject('client-made-up-by-the-page')).toBeNull()
  })
})
