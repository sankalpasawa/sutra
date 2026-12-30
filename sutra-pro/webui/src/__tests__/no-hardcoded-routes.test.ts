/** NO HAND-BUILT ROUTE: an in-app address is built by lib/routes.ts and nowhere else.
 *
 *  `teamRoute`, `projectRoute`, `agentOrgRoute` and `routeOfRef` decide the shape of every address once (one
 *  target is one string; the id kinds never mix; a query is always alphabetical). A screen that writes
 *  navigate(`/project/${id}`) or to="/team/x" or '#/team/x' or '/agent-org?view=chart' by hand brings back the bug class they were made to
 *  end: a team id sent to a plan page, a link that works in one place and 404s in another.
 *
 *  This test reads every production source file (not tests, not the e2e gate, not src/test helpers; and not lib/routes.ts itself) and
 *  fails on any string or template literal that carries `/project/`, `/team/`, `/p/`, `/agent-org`, `/library` or `/raw` as a route, `/vault?` or `?view=`.
 *  The fix is a builder from lib/routes.ts. Two places may name a top-level screen: components/shell/nav.ts (the sidebar's one list of
 *  destinations; those screens have no query to build) and the KNOWN list below, debt that can only shrink (a stale entry fails too).
 *
 *  The other direction fails as well: an exported builder in lib/routes.ts that no production file calls is dead code (libraryRoute and
 *  rawRoute lived on for months with only their own test as a caller), so it is deleted, not kept.
 *
 *  The old server pages (`/d/<team>/`, `/console`) are guarded by ui-stack-rules.test.ts (its legacy-route rule and its shrink-only KNOWN
 *  list), which already fails any new one; they are not repeated here. */
import { describe, expect, it } from 'vitest'

/** The text between a literal's quotes must not carry one of these. A route has `/` before the word and no word character, `.` or `-`
 *  before that `/`: so `./team/AgentPanel` (an import), `../screens/project/x` (an import) and `/api/teams/x` (an API path) are not routes. */
const ROUTE = /(^|[^A-Za-z0-9_.-])\/(?:(?:project|team|p)\/|(?:agent-org|library|raw)\b|vault\?)|\?view=/

/** Code with comment text blanked (a comment may quote a route to explain it; that is not a route). */
function stripComments(code: string): string {
  return code
    .split('\n')
    .map((line) => {
      const t = line.trim()
      if (t.startsWith('*') || t.startsWith('/*') || t.startsWith('//')) return ''
      return line.replace(/(^|[^:'"`])\/\/.*$/, '$1')
    })
    .join('\n')
}

const LITERAL = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g

/** Every string/template literal in `code` that builds an in-app route by hand. */
export function handBuiltRoutes(code: string): string[] {
  const found: string[] = []
  for (const line of stripComments(code).split('\n')) {
    for (const m of line.matchAll(LITERAL)) {
      if (ROUTE.test(m[2])) found.push(m[0])
    }
  }
  return found
}

/** file -> its hand-built routes. */
export function scan(files: Record<string, string>): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [file, code] of Object.entries(files)) {
    const hits = handBuiltRoutes(code)
    if (hits.length) out.set(file, hits)
  }
  return out
}

// Production source = every .ts/.tsx under src/ except tests, the e2e gate and test helpers. This file sits in src/__tests__/, so
// production keys come back as '../x' outside a test folder.
const raw = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const production: Record<string, string> = {}
for (const [key, code] of Object.entries(raw)) {
  if (key.startsWith('../') && !/\/(__tests__|e2e|test)\//.test(key)) production[key.slice(3)] = code
}
/** The one place an in-app route is built. */
const BUILDERS = 'lib/routes.ts'
/** The sidebar's list of destinations: top-level screens by path, with nothing to build. */
const NAV = 'components/shell/nav.ts'
/** Debt this gate was extended with: file -> how many hand-built routes it still holds. It can only shrink. */
const KNOWN: Record<string, number> = {}

/** The builders lib/routes.ts exports (`export function name`). */
export function builderNames(routes: string): string[] {
  return [...routes.matchAll(/^export function (\w+)/gm)].map((m) => m[1])
}

/** The builders that no OTHER file of `files` mentions. */
export function builderWithoutCaller(routes: string, files: Record<string, string>): string[] {
  const code = Object.values(files).map(stripComments)
  return builderNames(routes).filter((name) => !code.some((c) => new RegExp(`\\b${name}\\b`).test(c)))
}

describe('no screen builds an in-app route by hand', () => {
  it('reads the real source, builders included (a gate that scans nothing proves nothing)', () => {
    expect(Object.keys(production).length).toBeGreaterThan(100)
    expect(production[BUILDERS]).toContain('/team/')
    expect(handBuiltRoutes(production[BUILDERS]).length).toBeGreaterThan(0) // the scanner does see the builders' own strings
  })

  it('has no hand-built /project/, /team/, /p/, /agent-org, /library, /raw or ?view= outside lib/routes.ts, the sidebar list and the KNOWN debt', () => {
    const rest = { ...production }
    delete rest[BUILDERS]
    delete rest[NAV]
    const found = [...scan(rest)]
      .filter(([file, hits]) => hits.length > (KNOWN[file] ?? 0))
      .map(([file, hits]) => `${file}: ${hits.join(' ')}`)
    expect(found, 'build the address with lib/routes.ts (teamRoute, projectRoute, agentOrgRoute, ...)').toEqual([])
  })

  it('has no STALE KNOWN entry: a file that now uses a builder is deleted from the list', () => {
    const now = scan(Object.fromEntries(Object.entries(production).filter(([file]) => file in KNOWN)))
    const stale = Object.entries(KNOWN).filter(([file, n]) => (now.get(file)?.length ?? 0) !== n).map(([file]) => file)
    expect(stale).toEqual([])
  })

  it('has no exported builder without a production caller (dead code is deleted)', () => {
    const others = { ...production }
    delete others[BUILDERS]
    expect(builderNames(production[BUILDERS]).length).toBeGreaterThan(3)
    expect(builderWithoutCaller(production[BUILDERS], others)).toEqual([])
  })
})

describe('the scanner itself (so the guard cannot go quietly blind)', () => {
  const hit = (code: string): number => handBuiltRoutes(code).length

  it('catches a route written out, in every quote style and as a template', () => {
    expect(hit('navigate(`/project/${id}`)')).toBe(1)
    expect(hit("navigate('/team/web-design')")).toBe(1)
    expect(hit('<Link to="/team/web-design?tab=how">x</Link>')).toBe(1)
    expect(hit("const to = '/p/prj_0a1b2c3d4e5f'")).toBe(1)
    expect(hit("const href = '#/team/web-design'")).toBe(1)
    expect(hit('const to = `${base}/team/${id}`')).toBe(1)
    expect(hit("navigate('/agent-org?view=chart')")).toBe(1)
    expect(hit('const q = `?view=${v}`')).toBe(1)
  })

  it('leaves the builders, imports, API paths and comments alone', () => {
    expect(hit("navigate(teamRoute('web-design'))")).toBe(0)
    expect(hit("import { AgentPanel } from './team/AgentPanel'")).toBe(0)
    expect(hit("import { x } from '../screens/project/projectGraph'")).toBe(0)
    expect(hit("const lazy = () => import('../../three/StepFlowScene')")).toBe(0)
    expect(hit("api.get('/api/teams/web-design/files')")).toBe(0)
    expect(hit('api.get(`/api/projects/${id}`)')).toBe(0)
    expect(hit(" *  the page is /team/<id>, built by teamRoute")).toBe(0)
    expect(hit("// '/project/x' was the old page")).toBe(0)
    expect(hit('<p>Each team has its own page.</p>')).toBe(0)
  })

  it('catches the top-level screens written out, and leaves API paths, imports and comments about them alone', () => {
    expect(hit("navigate('/agent-org')")).toBe(1)
    expect(hit("const to = '/library?tab=skills'")).toBe(1)
    expect(hit('<Link to={`/library?entry=${name}&tab=templates`}>x</Link>')).toBe(1) // a step's library row links by libraryRoute (D570), never by hand
    expect(hit("const href = '#/library?entry=prd-problem%402'")).toBe(1)
    expect(hit("navigate(`/project/${id}?tab=page`)")).toBe(1)
    expect(hit('<Link to="/raw">x</Link>')).toBe(1)
    expect(hit("navigate(`/vault?note=${path}`)")).toBe(1)
    expect(hit("{ to: '/vault', label: 'Vault' }")).toBe(0) // a screen by its bare name builds nothing
    expect(hit("api.get('/api/library/skills')")).toBe(0)
    expect(hit("api.get('/api/raw/calls')")).toBe(0)
    expect(hit("import { x } from '../screens/library/Catalog'")).toBe(0)
    expect(hit("const k = '/rawness'")).toBe(0)
    expect(hit("// navigate('/agent-org') was the old way")).toBe(0)
  })

  it('finds a builder nobody calls, and counts a call in another file', () => {
    const routes = 'export function a() {}\nexport function b() {}\nexport const c = 1'
    expect(builderNames(routes)).toEqual(['a', 'b'])
    expect(builderWithoutCaller(routes, { 'x.ts': 'a()', 'y.ts': '// b() only in a comment\nconst ab = 1' })).toEqual(['b'])
    expect(builderWithoutCaller(routes, { 'x.ts': 'a(); b()' })).toEqual([])
  })

  it('reports the offending literal, per file', () => {
    const files = { 'a.tsx': "navigate(`/project/${id}`)\nconst ok = 1", 'b.tsx': 'const ok = 2' }
    expect([...scan(files)]).toEqual([['a.tsx', ['`/project/${id}`']]])
  })
})
