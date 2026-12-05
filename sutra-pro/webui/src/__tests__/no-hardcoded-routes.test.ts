/** NO HAND-BUILT ROUTE: an in-app address is built by lib/routes.ts and nowhere else.
 *
 *  `teamRoute`, `projectRoute`, `agentOrgRoute`, `libraryRoute`, `rawRoute` and `routeOfRef` decide the shape of every address once (one
 *  target is one string; the id kinds never mix; a query is always alphabetical). A screen that writes
 *  navigate(`/project/${id}`) or to="/team/x" or '#/team/x' or '/agent-org?view=chart' by hand brings back the bug class they were made to
 *  end: a team id sent to a plan page, a link that works in one place and 404s in another.
 *
 *  This test reads every production source file (not tests, not the e2e gate, not src/test helpers; and not lib/routes.ts itself) and
 *  fails on any string or template literal that carries `/project/`, `/team/`, `/p/` as a route, or `?view=`. The allow-list is EMPTY and
 *  can only stay empty: the fix is always a builder from lib/routes.ts.
 *
 *  The old server pages (`/d/<team>/`, `/console`) are guarded by ui-stack-rules.test.ts (its legacy-route rule and its shrink-only KNOWN
 *  list), which already fails any new one; they are not repeated here. */
import { describe, expect, it } from 'vitest'

/** The text between a literal's quotes must not carry one of these. A route has `/` before the word and no word character, `.` or `-`
 *  before that `/`: so `./team/AgentPanel` (an import), `../screens/project/x` (an import) and `/api/teams/x` (an API path) are not routes. */
const ROUTE = /(^|[^A-Za-z0-9_.-])\/(project|team|p)\/|\?view=/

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

describe('no screen builds an in-app route by hand', () => {
  it('reads the real source, builders included (a gate that scans nothing proves nothing)', () => {
    expect(Object.keys(production).length).toBeGreaterThan(100)
    expect(production[BUILDERS]).toContain('/team/')
    expect(handBuiltRoutes(production[BUILDERS]).length).toBeGreaterThan(0) // the scanner does see the builders' own strings
  })

  it('has no hand-built /project/, /team/, /p/ or ?view= outside lib/routes.ts (the allow-list is empty)', () => {
    const rest = { ...production }
    delete rest[BUILDERS]
    const found = [...scan(rest)].map(([file, hits]) => `${file}: ${hits.join(' ')}`)
    expect(found, 'build the address with lib/routes.ts (teamRoute, projectRoute, agentOrgRoute, ...)').toEqual([])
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

  it('reports the offending literal, per file', () => {
    const files = { 'a.tsx': "navigate(`/project/${id}`)\nconst ok = 1", 'b.tsx': 'const ok = 2' }
    expect([...scan(files)]).toEqual([['a.tsx', ['`/project/${id}`']]])
  })
})
