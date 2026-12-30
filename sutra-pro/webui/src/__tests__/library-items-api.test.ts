import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { COUNTS, libraryPage, templateRows, wireSkill, wireTemplate } from '../test/fixtures/library'
import { fetchSkills, fetchTemplates, filterKeyOf, libraryUrl, mapSkill, mapTemplate, originsOf } from '../api/libraryItems'

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

describe('libraryUrl', () => {
  it('is the one canonical URL, with the origin and the search only when they are set', () => {
    expect(libraryUrl({ kind: 'template', origins: ['base', 'starter'], q: 'prd', offset: 24, limit: 24 })).toBe(
      '/api/vault/library?kind=template&origin=base%2Cstarter&q=prd&offset=24&limit=24',
    )
    expect(libraryUrl({ kind: 'template', offset: 0, limit: 24 })).toBe('/api/vault/library?kind=template&offset=0&limit=24')
    expect(libraryUrl({ kind: 'template', origins: [], q: '  ', offset: 0, limit: 12 })).toBe('/api/vault/library?kind=template&offset=0&limit=12')
  })

  it('encodes the search text and never sends an origin for skills', () => {
    expect(libraryUrl({ kind: 'template', q: 'a b&c', offset: 0, limit: 24 })).toBe('/api/vault/library?kind=template&q=a%20b%26c&offset=0&limit=24')
    expect(libraryUrl({ kind: 'skill', origins: ['agent'], offset: 0, limit: 12 })).toBe('/api/vault/library?kind=skill&offset=0&limit=12')
  })

  it('maps the origin choice to the server origins', () => {
    expect(originsOf('all')).toEqual([])
    expect(originsOf('builtin')).toEqual(['base', 'starter'])
    expect(originsOf('agent')).toEqual(['agent'])
  })
})

describe('mapping', () => {
  it('a template carries its origin, its type, its version, what it is for and how its uses went', () => {
    const t = mapTemplate(wireTemplate(1, { origin: 'agent', version: 3, about: ' Rules, each with a test ', checked: 4, passed: 3 }))
    expect(t).toMatchObject({ id: 'library/prd/specs/spec-1/v1.md', type: 'PRD', version: 'v3', origin: 'agent', about: 'Rules, each with a test', checked: 4, passed: 3 })
    expect(mapTemplate(wireTemplate(1))).toMatchObject({ about: null, checked: 0, passed: 0 })
    expect(mapTemplate(wireTemplate(1, { checked: 1, passed: 5 }))?.passed).toBe(1)
  })

  it('drops a template whose origin is not a listed one', () => {
    expect(mapTemplate(wireTemplate(1, { origin: 'mock' }))).toBeNull()
    expect(mapTemplate(wireTemplate(1, { origin: undefined }))).toBeNull()
  })

  it('keeps a skill only when an agent made it', () => {
    expect(mapSkill(wireSkill(1, 3))?.ruleCount).toBe(3)
    expect(mapSkill(wireSkill(1, 3, { origin: 'base' }))).toBeNull()
    expect(mapSkill(wireSkill(1, 3, { origin: 'pack' }))).toBeNull()
  })

  it('a rule with a word that is not always, ask or never is dropped', () => {
    const s = mapSkill(wireSkill(1, 1, { rules: [{ function: 'audit', tag: 'maybe', text: 'x' }, { function: 'audit', tag: 'ASK', text: 'y' }], rule_count: 2 }))
    expect(s?.rules).toEqual([{ fn: 'audit', tag: 'ask', text: 'y' }])
  })
})

describe('reads', () => {
  it('fetchTemplates asks the exact URL and maps the counts', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=template&origin=agent&offset=0&limit=24': libraryPage('template', templateRows(1, 2), 2, 0, 24, { agent: 2 }) })
    const page = await fetchTemplates({ origins: ['agent'], offset: 0, limit: 24 })
    expect(page.total).toBe(2)
    expect(page.counts).toEqual({ base: COUNTS.base, starter: COUNTS.starter, agent: 2, ofTests: COUNTS.hidden_mock, noMaker: 0, all: null, standing: { proven: 0, provisional: 0, dropped: 0 } })
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=template&origin=agent&offset=0&limit=24' }])
  })

  it('fetchSkills asks for where they stand, and counts each', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=skill&standing=proven&q=list&offset=0&limit=10': libraryPage('skill', [], 0, 0, 10, { proven: 3, provisional: 7, dropped: 1 }) })
    const page = await fetchSkills({ standing: 'proven', q: ' list ', offset: 0, limit: 10 })
    expect(page.counts.standing).toEqual({ proven: 3, provisional: 7, dropped: 1 })
    expect(page.filter).toBe(filterKeyOf({ standing: 'proven', q: 'list' }))
  })

  it('fetchSkills asks kind=skill', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=skill&offset=12&limit=12': libraryPage('skill', [], 0, 12, 12) })
    const page = await fetchSkills({ offset: 12, limit: 12 })
    expect(page).toMatchObject({ items: [], total: 0, offset: 12, limit: 12 })
  })
})

describe('D805: one row per template', () => {
  it('names the template, the runs that used it and the day it was last used', () => {
    const t = mapTemplate(wireTemplate(1, { family: 'library/goal/work/test-pulse-r1', used_runs: 4, last_used: '2026-12-01' }))
    expect(t && [t.family, t.usedRuns, t.lastUsed]).toEqual(['library/goal/work/test-pulse-r1', 4, '2026-12-01'])
  })

  it('an older server (no grouping) is used as often as it was reused, and a bad date is none', () => {
    const t = mapTemplate(wireTemplate(1, { reused: 2, last_used: 'yesterday' }))
    expect(t && [t.family, t.usedRuns, t.lastUsed]).toEqual([null, 2, null])
  })

  it('the count of all templates is the server’s own (a template with versions of two origins is one)', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=template&offset=0&limit=24': libraryPage('template', templateRows(1, 2), 2, 0, 24, { ...COUNTS, all: 61 }) })
    expect((await fetchTemplates({ offset: 0, limit: 24 })).counts.all).toBe(61)
  })
})
