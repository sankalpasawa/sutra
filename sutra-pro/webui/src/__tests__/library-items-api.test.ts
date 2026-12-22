import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { COUNTS, libraryPage, templateRows, wireSkill, wireTemplate } from '../test/fixtures/library'
import { fetchSkills, fetchTemplates, isNewToday, libraryUrl, mapSkill, mapTemplate, originsOf } from '../api/libraryItems'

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
  it('a template carries its origin, its maker, its version and its business', () => {
    const t = mapTemplate(wireTemplate(1, { origin: 'agent', made_by: { run: 'j2-1', date: '2026-12-01' }, version: 3, business: 'Acme' }))
    expect(t).toMatchObject({ id: 'library/prd/specs/spec-1/v1.md', type: 'PRD', version: 'v3', kind: 'specialised', origin: 'agent', business: 'Acme', madeBy: { run: 'j2-1', date: '2026-12-01' } })
  })

  it('drops a template whose origin is not a listed one, and a maker with no run', () => {
    expect(mapTemplate(wireTemplate(1, { origin: 'mock' }))).toBeNull()
    expect(mapTemplate(wireTemplate(1, { origin: undefined }))).toBeNull()
    expect(mapTemplate(wireTemplate(1, { made_by: { run: '  ' } }))?.madeBy).toBeNull()
  })

  it('a template carries its field count, the id it extends, its reuse count and its time; an unknown stays null, never a zero (LIB-8, LIB-10)', () => {
    expect(mapTemplate(wireTemplate(1, { fields: 14, extends: ' prd/overview@generic/1 ', reused: 6, mtime: 1700000000 }))).toMatchObject({
      fields: 14,
      extends: 'prd/overview@generic/1',
      reused: 6,
      mtime: 1700000000,
    })
    expect(mapTemplate(wireTemplate(1, { fields: null, extends: null, reused: undefined, mtime: null }))).toMatchObject({ fields: null, extends: null, reused: 0, mtime: null })
    expect(mapTemplate(wireTemplate(1, { fields: 0 }))?.fields).toBe(0)
    expect(mapTemplate(wireTemplate(1, { fields: -2, extends: 4, reused: -1 }))).toMatchObject({ fields: null, extends: null, reused: 0 })
    expect(mapSkill(wireSkill(1, 1, { reused: 3, mtime: 5 }))).toMatchObject({ reused: 3, mtime: 5 })
  })

  it('"new today" is an agent item written less than 24 hours ago, and never a built-in or one dated in the future', () => {
    const now = 1_800_000_000_000
    const agent = { run: 'j2-1' }
    expect(isNewToday({ madeBy: agent, mtime: now / 1000 - 86399 }, now)).toBe(true)
    expect(isNewToday({ madeBy: agent, mtime: now / 1000 - 86400 }, now)).toBe(false)
    expect(isNewToday({ madeBy: agent, mtime: now / 1000 + 60 }, now)).toBe(false)
    expect(isNewToday({ madeBy: null, mtime: now / 1000 - 10 }, now)).toBe(false)
    expect(isNewToday({ madeBy: agent, mtime: null }, now)).toBe(false)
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
    expect(page.counts).toEqual({ base: COUNTS.base, starter: COUNTS.starter, agent: 2, all: null, hiddenMock: COUNTS.hidden_mock, unverified: 0 })
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=template&origin=agent&offset=0&limit=24' }])
  })

  it('fetchSkills asks kind=skill', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=skill&offset=12&limit=12': libraryPage('skill', [], 0, 12, 12) })
    const page = await fetchSkills({ offset: 12, limit: 12 })
    expect(page).toMatchObject({ items: [], total: 0, offset: 12, limit: 12 })
  })
})

describe('D805: one card per template', () => {
  it('maps the template, its version count, the runs that used it, the day it was last used and its versions, newest first', () => {
    const t = mapTemplate(
      wireTemplate(1, {
        origin: 'agent',
        made_by: { run: 'j2-20261213-090000-made', workflow: 'W-6' },
        version: 3,
        family: 'library/goal/work/test-pulse-r1',
        version_count: 3,
        used_runs: 4,
        last_used: '2026-12-01',
        versions: [
          { version: 3, origin: 'agent', made_by: { run: 'j2-c' } },
          { version: 2, origin: 'starter', made_by: { run: 'seed' } },
          { version: 0, origin: 'agent' },
          { version: 1, origin: 'mock' },
        ],
      }),
    )
    expect(t && [t.family, t.versionCount, t.usedRuns, t.lastUsed]).toEqual(['library/goal/work/test-pulse-r1', 3, 4, '2026-12-01'])
    expect(t?.versions).toEqual([
      { version: 3, origin: 'agent', madeBy: { run: 'j2-c' } },
      { version: 2, origin: 'starter', madeBy: null },
    ])
  })

  it('an older server (no grouping) reads as one version, used as often as it was reused, and a bad date as none', () => {
    const t = mapTemplate(wireTemplate(1, { reused: 2, last_used: 'yesterday' }))
    expect(t && [t.family, t.versionCount, t.usedRuns, t.lastUsed, t.versions]).toEqual([null, 1, 2, null, []])
  })

  it('the count of all templates is the server’s own (a template with versions of two origins is one)', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=template&offset=0&limit=24': libraryPage('template', templateRows(1, 2), 2, 0, 24, { ...COUNTS, all: 61 }) })
    expect((await fetchTemplates({ offset: 0, limit: 24 })).counts.all).toBe(61)
  })
})
