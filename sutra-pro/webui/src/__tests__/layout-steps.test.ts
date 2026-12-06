// @vitest-environment node
import config from '../../scripts/layout/config.mjs'
import { assertionDetail, assertionExpression, describeStep, pagesOf, roleSelector, targetOf, validateSteps } from '../../scripts/layout/steps.mjs'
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
    ],
    assertions: { '/': [{ name: 'first paint', expr: 'true' }] },
  }
  const labels = (state: string, o: { live?: boolean; pinned?: string[] | null } = {}) => pagesOf(cfg, { state, ...o }).map((p) => p.label)

  it('full: every route, then the interactions that run in full; empty adds its own route and its own interactions', () => {
    expect(labels('full')).toEqual(['/', '/library', '/library [both]', '/ [full only]'])
    expect(labels('empty')).toEqual(['/', '/library', '/team/new', '/library [both]', '/team/new [empty only]'])
  })

  it('a plain route carries its first-paint assertions; an interaction carries its storage, its steps and its after-steps assertions', () => {
    const pages = pagesOf(cfg, { state: 'full' })
    expect(pages[0]).toEqual({ label: '/', route: '/', storage: {}, steps: [], assertions: [{ name: 'first paint', expr: 'true' }], after: [] })
    expect(pages[3]).toEqual({ label: '/ [full only]', route: '/', storage: { 'sutra:start-style': 'calm' }, steps: [], assertions: [], after: [{ name: 'after', expr: 'true' }] })
  })

  it('a live server gets plain routes only: no interaction, no assertion', () => {
    const pages = pagesOf(cfg, { state: 'live', live: true })
    expect(pages.map((p) => p.label)).toEqual(['/', '/library'])
    expect(pages.every((p) => p.assertions.length === 0 && p.steps.length === 0)).toBe(true)
  })

  it("`only: 'interactions'` (LAYOUT_ONLY) drops the plain routes and keeps what opens something", () => {
    expect(pagesOf(cfg, { state: 'full', only: 'interactions' }).map((p) => p.label)).toEqual(['/library [both]', '/ [full only]'])
  })

  it('a pin keeps the pages that name its label or its route, and a name that is no page is a plain route', () => {
    expect(labels('full', { pinned: ['/library'] })).toEqual(['/library', '/library [both]'])
    expect(labels('full', { pinned: ['/library [both]'] })).toEqual(['/library [both]'])
    expect(labels('full', { pinned: ['/somewhere-else', '/library [both]'] })).toEqual(['/somewhere-else', '/library [both]'])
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

  it('no step clicks a control that writes (send, create, save, delete, stop, pause, answer): the audit is read-only, and a write fails the run anyway', () => {
    const writers = ['Send', 'Create project', 'Save', 'Delete', 'Archive', 'Stop everything', 'Stop this step', 'Pause', 'Try again', 'Answer', 'Keep it', 'Got it', 'Turn on notices', 'No thanks', 'Undo']
    const named: string[] = []
    for (const it of config.interactions) {
      for (const s of it.steps) {
        const t = 'click' in s ? s.click : null
        if (t && typeof t === 'object' && 'name' in t) named.push(t.name)
      }
    }
    expect(named.length).toBeGreaterThan(20)
    expect(named.filter((n) => writers.includes(n))).toEqual([])
  })
})
