// @vitest-environment node
import config from '../../scripts/layout/config.mjs'
import { loadScope } from '../../scripts/layout/fixture-server.mjs'
import { assertionDetail, assertionExpression, describeStep, pagesOf, roleSelector, targetOf, unmadeWrites, validateScope, validateSteps, writeKey } from '../../scripts/layout/steps.mjs'
import type { Step } from '../../scripts/layout/steps.mjs'

/** The audit's steps and its page list (scripts/layout/steps.mjs). The browser side (a real click, a hover, a missing target) is proven by
 *  selftest.mjs against Chrome; these tests prove the grammar, the page list and the config itself on hand-made input. */

describe('validateSteps: the grammar', () => {
  it('accepts the four step kinds with every kind of target', () => {
    const steps: Step[] = [
      { click: '.ui-disc-head' },
      { click: { role: 'button', name: 'Start from this', nth: 1, within: '.attn' } },
      { hover: { text: 'Hover me' } },
      { type: { into: { role: 'textbox', name: 'Find' }, text: 'bean' } },
      { wait: 250 },
      { click: { role: 'button', name: 'Chat with Identity', contains: true }, unless: '.proj-body > .lc' },
    ]
    expect(validateSteps(steps)).toEqual([])
  })

  it('names every malformed step by its position and what is wrong', () => {
    expect(validateSteps('click')).toEqual(['steps must be an array'])
    expect(validateSteps([null, { click: '' }, { click: '.a', hover: '.b' }, { wait: -1 }, { wait: 20000 }, { type: { into: '.x', text: '' } }, { tap: '.a' }, { click: { role: 'button' } }])).toEqual([
      'step 1 is not an object',
      'step 2: click needs a selector, { role, name } or { text }',
      'step 3 must have exactly one of click, hover, type, wait',
      'step 4: wait is a number of ms, 0 to 10000',
      'step 5: wait is a number of ms, 0 to 10000',
      'step 6: type needs { into: TARGET, text }',
      'step 7 must have exactly one of click, hover, type, wait',
      'step 8: click needs a selector, { role, name } or { text }',
    ])
    expect(validateSteps([{ click: '.a', unless: '' }])).toEqual(['step 1: unless is a CSS selector'])
  })
})

describe('describeStep and targetOf', () => {
  it('writes a step as the sentence a report prints', () => {
    expect(describeStep({ click: { role: 'button', name: 'Start from this' } })).toBe('click button "Start from this"')
    expect(describeStep({ click: { role: 'tab', name: 'Skills', nth: 1, within: '.lib' } })).toBe('click tab "Skills" #2 in .lib')
    expect(describeStep({ hover: '[data-rail]' })).toBe('hover [data-rail]')
    expect(describeStep({ type: { into: { role: 'textbox', name: 'Find' }, text: 'bean' } })).toBe('type "bean" into textbox "Find"')
    expect(describeStep({ click: { text: 'Archived' } })).toBe('click text "Archived"')
    expect(describeStep({ wait: 300 })).toBe('wait 300ms')
    expect(describeStep({ click: '.open', unless: '.proj-body > .lc' })).toBe('click .open unless .proj-body > .lc')
    expect(describeStep({ hover: { role: 'navigation', name: 'Projects and sections', at: { x: 2, y: 300 } } })).toBe('hover navigation "Projects and sections" at 2,300')
  })

  it('finds the target of the three steps that have one', () => {
    expect(targetOf({ click: '.a' })).toBe('.a')
    expect(targetOf({ hover: '.b' })).toBe('.b')
    expect(targetOf({ type: { into: '.c', text: 'x' } })).toBe('.c')
  })

  it('maps a role to the elements that carry it, and an unknown role to the role attribute', () => {
    expect(roleSelector('button')).toBe('button, [role="button"], summary')
    expect(roleSelector('tab')).toBe('[role="tab"]')
    expect(roleSelector('dialog')).toBe('[role="dialog"]')
  })
})

describe('assertions', () => {
  it('wraps the expression so it reads ctx', () => {
    expect(assertionExpression("ctx.theme === 'dark'", { theme: 'dark', width: 1280, state: 'full' })).toBe('((ctx) => (ctx.theme === \'dark\'))({"theme":"dark","width":1280,"state":"full"})')
  })

  it('passes only on true; a string is the detail; anything else says what it was', () => {
    expect(assertionDetail(true)).toBeNull()
    expect(assertionDetail('no team link on the page')).toBe('no team link on the page')
    expect(assertionDetail(false)).toBe('evaluated to false, not true')
    expect(assertionDetail(0)).toBe('evaluated to 0, not true')
    expect(assertionDetail(undefined)).toBe('evaluated to undefined, not true')
    expect(assertionDetail('')).toBe('evaluated to "", not true')
  })
})

describe('pagesOf: the pages one state audits', () => {
  const cfg = {
    routes: ['/', '/library'],
    emptyRoutes: ['/team/new'],
    interactions: [
      { name: 'both', route: '/library', steps: [{ click: '.a' }] },
      { name: 'full only', route: '/', states: ['full'], storage: { 'sutra:start-style': 'calm' }, steps: [], assertions: [{ name: 'after', expr: 'true' }] },
      { name: 'empty only', route: '/team/new', states: ['empty'], steps: [{ click: '.c' }] },
      { name: 'after a write', route: '/library', scopes: ['made', 'sent'], steps: [{ click: '.d' }] },
    ],
    assertions: { '/': [{ name: 'first paint', expr: 'true' }] },
  }
  const labels = (state: string, o: { live?: boolean; pinned?: string[] | null } = {}) => pagesOf(cfg, { state, ...o }).map((p) => p.label)

  it('full: every route, then the interactions that run in full; empty adds its own route and its own interactions', () => {
    expect(labels('full')).toEqual(['/', '/library', '/library [both]', '/ [full only]', '/library [after a write]'])
    expect(labels('empty')).toEqual(['/', '/library', '/team/new', '/library [both]', '/team/new [empty only]', '/library [after a write]'])
  })

  it('a plain route carries its first-paint assertions; an interaction carries its storage, its scopes, its steps and its after-steps assertions', () => {
    const pages = pagesOf(cfg, { state: 'full' })
    expect(pages[0]).toEqual({ label: '/', route: '/', storage: {}, scopes: [], steps: [], assertions: [{ name: 'first paint', expr: 'true' }], after: [] })
    expect(pages[3]).toEqual({ label: '/ [full only]', route: '/', storage: { 'sutra:start-style': 'calm' }, scopes: [], steps: [], assertions: [], after: [{ name: 'after', expr: 'true' }] })
    expect(pages[4]).toEqual({ label: '/library [after a write]', route: '/library', storage: {}, scopes: ['made', 'sent'], steps: [{ click: '.d' }], assertions: [], after: [] })
  })

  it('a live server gets plain routes only: no interaction, no assertion, and so no scope (the only place a write is allowed)', () => {
    const pages = pagesOf(cfg, { state: 'live', live: true })
    expect(pages.map((p) => p.label)).toEqual(['/', '/library'])
    expect(pages.every((p) => p.assertions.length === 0 && p.steps.length === 0 && p.scopes.length === 0)).toBe(true)
  })

  it("`only: 'interactions'` (LAYOUT_ONLY) drops the plain routes and keeps what opens something", () => {
    expect(pagesOf(cfg, { state: 'full', only: 'interactions' }).map((p) => p.label)).toEqual(['/library [both]', '/ [full only]', '/library [after a write]'])
  })

  it('a pin keeps the pages that name its label or its route, and a name that is no page is a plain route', () => {
    expect(labels('full', { pinned: ['/library'] })).toEqual(['/library', '/library [both]', '/library [after a write]'])
    expect(labels('full', { pinned: ['/library [both]'] })).toEqual(['/library [both]'])
    expect(labels('full', { pinned: ['/somewhere-else', '/library [both]'] })).toEqual(['/somewhere-else', '/library [both]'])
  })
})

describe('scopes: the only place the audit lets a page write', () => {
  it('names a request by its method and its path, never its query or its origin', () => {
    expect(writeKey('post', '/api/teams')).toBe('POST /api/teams')
    expect(writeKey('POST', 'http://127.0.0.1:8781/api/projects?client_id=x')).toBe('POST /api/projects')
    expect(writeKey('PUT', '/api/connectors/workdir')).toBe('PUT /api/connectors/workdir')
  })

  it('accepts a scope of write answers and reads, with a prefix read ending in *', () => {
    const scope = {
      writes: { 'POST /api/teams': { status: 201, body: { team: { id: 'a' } } }, 'POST /api/projects': { status: 202, body: null } },
      reads: { '/api/projects?client_id=*': [], '/api/chats/cs_org/messages?after=6&limit=200': { messages: [] } },
    }
    expect(validateScope(scope, 'x')).toEqual([])
    expect(validateScope({}, 'x')).toEqual([])
  })

  it('a scope whose write the page did not make exactly once is a finding named after that write (not once is none, or twice)', () => {
    const keys = ['POST /api/teams', 'POST /api/projects']
    const made = (...urls: string[]) => urls.map((url) => ({ method: 'POST', url }))
    expect(unmadeWrites(keys, made('/api/teams', '/api/projects?client_id=x'))).toEqual([])
    const none = unmadeWrites(keys, made('/api/teams'))
    expect(none.map((f) => [f.rule, f.selector, f.severity])).toEqual([['write-not-made', 'POST /api/projects', 'error']])
    expect(none[0]!.detail).toBe('the scope of this page allows POST /api/projects once and the page made it 0 time(s): the state measured is not the one after the write')
    expect(unmadeWrites(keys, made('/api/teams', '/api/teams', '/api/projects')).map((f) => f.selector)).toEqual(['POST /api/teams'])
    expect(unmadeWrites([], made('/api/teams'))).toEqual([])
  })

  it('names every problem: a GET or an unknown method as a write, a path outside /api/, a query in a write key, a non-2xx or bodiless answer, a * in the middle, an unknown key', () => {
    expect(validateScope([], 'x')).toEqual(['scope x: expected an object of { writes, reads }'])
    expect(validateScope({ other: 1 }, 'x')).toEqual(['scope x: unknown key "other" (writes, reads)'])
    const bad = {
      writes: { 'GET /api/teams': { status: 200, body: 1 }, 'POST /other': { status: 201, body: 1 }, 'POST /api/teams?x=1': { status: 201, body: 1 }, 'POST /api/a': { status: 500, body: 1 }, 'PUT /api/b': { status: 200 } },
      reads: { '/other': 1, '/api/a*b': 1 },
    }
    const problems = validateScope(bad, 'x')
    expect(problems).toHaveLength(7)
    expect(problems.join(' | ')).toMatch(/write "GET \/api\/teams" is not "<POST\|PUT\|PATCH\|DELETE> \/api\/<path>"/)
    expect(problems.join(' | ')).toMatch(/write "POST \/other" is not/)
    expect(problems.join(' | ')).toMatch(/write "POST \/api\/teams\?x=1" is not/)
    expect(problems.join(' | ')).toMatch(/write "POST \/api\/a" answers \{ status: 2xx, body \}/)
    expect(problems.join(' | ')).toMatch(/write "PUT \/api\/b" answers \{ status: 2xx, body \}/)
    expect(problems.join(' | ')).toMatch(/read "\/other" is not an \/api\/ url/)
    expect(problems.join(' | ')).toMatch(/read "\/api\/a\*b" may end in \*/)
  })
})

describe('the real config.mjs', () => {
  const states = Object.keys(config.states)

  it('has well-formed steps in every interaction, a unique name per route, and a route the audit knows', () => {
    const seen = new Set<string>()
    for (const it of config.interactions) {
      expect([it.name, validateSteps(it.steps)]).toEqual([it.name, []])
      const key = `${it.route} [${it.name}]`
      expect(seen.has(key), key).toBe(false)
      seen.add(key)
      for (const s of it.states ?? []) expect(states, key).toContain(s)
      expect(it.route.startsWith('/'), key).toBe(true)
      expect(it.name.trim(), key).not.toBe('')
    }
  })

  it('every assertion has a name and an expression, on a route the audit visits', () => {
    for (const [route, list] of Object.entries(config.assertions)) {
      expect(config.routes, route).toContain(route)
      for (const a of list) {
        expect(a.name.trim(), route).not.toBe('')
        expect(a.expr.trim(), a.name).not.toBe('')
      }
    }
  })

  const writers = ['Send', 'Create project', 'Create and start', 'Save', 'Delete', 'Archive', 'Stop everything', 'Stop this step', 'Pause', 'Try again', 'Answer', 'Keep it', 'Got it', 'Turn on notices', 'No thanks', 'Undo']
  const clicked = (steps: Step[]): string[] =>
    steps.flatMap((s) => {
      const t = 'click' in s ? s.click : null
      return t && typeof t === 'object' && 'name' in t ? [t.name] : []
    })

  /** A scope may answer writes (the New project pages) or only replace reads (a longer sidebar for the menu pages): only the first kind lets a page write. */
  const mayWrite = (it: { scopes?: string[] }): boolean => (it.scopes?.length ? loadScope(`src/test/fixtures/${config.scopeDir}`, it.scopes).writes.size > 0 : false)

  it('no step clicks a control that writes (send, create, save, delete, stop, pause, answer): the audit is read-only, and a write fails the run anyway, unless the interaction names a scope that answers writes', () => {
    const named = config.interactions.filter((it) => !mayWrite(it)).flatMap((it) => clicked(it.steps))
    expect(named.length).toBeGreaterThan(20)
    expect(named.filter((n) => writers.includes(n))).toEqual([])
  })

  it('an interaction whose scope answers writes clicks exactly one control that writes: Create (the only write the audit makes), and every other interaction names none', () => {
    const scoped = config.interactions.filter(mayWrite)
    expect(scoped.map((it) => it.name)).toEqual(['made: request sent and the plan is being drafted', 'made: the project is found', 'made: the plan could not be made', 'made: no first request'])
    for (const it of scoped) {
      const writes = clicked(it.steps).filter((n) => writers.includes(n))
      expect([it.name, writes.length, ['Create and start', 'Create project'].includes(writes[0]!)]).toEqual([it.name, 1, true])
      expect(it.route).toBe('/new')
    }
  })
})
