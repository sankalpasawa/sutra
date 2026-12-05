import { fetchSkills, fetchTemplates, libraryUrl, mapSkill, mapTemplate, originsOf } from '../api/libraryItems'
import { COUNTS, skillPage, skillWire, templatePage, templateWire } from '../test/fixtures/library'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

/** api/libraryItems.ts: the one URL, and what the page may show. */

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

describe('libraryUrl', () => {
  it('is the one canonical URL: kind, origin, q, offset, limit; origin and q left out when empty', () => {
    expect(libraryUrl({ kind: 'template', origins: ['base', 'starter'], q: 'prd', offset: 24, limit: 24 })).toBe(
      '/api/vault/library?kind=template&origin=base%2Cstarter&q=prd&offset=24&limit=24',
    )
    expect(libraryUrl({ kind: 'template', origins: [], q: '  ', offset: 0, limit: 24 })).toBe('/api/vault/library?kind=template&offset=0&limit=24')
    expect(libraryUrl({ kind: 'skill', q: 'a b', offset: 12, limit: 12 })).toBe('/api/vault/library?kind=skill&q=a%20b&offset=12&limit=12')
  })

  it('never sends an origin for skills', () => {
    expect(libraryUrl({ kind: 'skill', origins: ['agent'], offset: 0, limit: 12 })).toBe('/api/vault/library?kind=skill&offset=0&limit=12')
  })

  it('maps the origin choice to the server origins', () => {
    expect(originsOf('all')).toEqual([])
    expect(originsOf('builtin')).toEqual(['base', 'starter'])
    expect(originsOf('agent')).toEqual(['agent'])
  })
})

describe('what the page may show', () => {
  it('maps a template with its maker and the type name the server sent', () => {
    expect(mapTemplate(templateWire(3, { origin: 'agent', version: 2, business: 'Acme' }) as never)).toEqual({
      id: 'library/prd/components/t3/v1.md',
      name: 'Template 3',
      type: 'Website product requirements',
      version: 'v2',
      kind: 'specialised',
      origin: 'agent',
      madeBy: { run: 'j2-20261107-032203-632e', workflow: 'plan', date: '2026-11-07' },
      business: 'Acme',
    })
  })

  it('drops a template whose origin is not one the Library may list', () => {
    expect(mapTemplate(templateWire(1, { origin: 'mock' }) as never)).toBeNull()
    expect(mapTemplate(templateWire(1, { origin: 'unverified' }) as never)).toBeNull()
    expect(mapTemplate(templateWire(1) as never)?.origin).toBe('starter')
  })

  it('keeps a skill only when an agent made it', () => {
    expect(mapSkill(skillWire(1, 2) as never)?.madeBy).toEqual({ run: 'j2-20261107-032237-632e' })
    expect(mapSkill(skillWire(1, 2, { origin: 'pack' }) as never)).toBeNull()
    expect(mapSkill(skillWire(1, 2, { origin: 'starter' }) as never)).toBeNull()
  })

  it('keeps the whole rule count when the server sent only the first rules', () => {
    const s = mapSkill(skillWire(1, 14) as never)
    expect(s?.rules).toHaveLength(12)
    expect(s?.ruleCount).toBe(14)
  })
})

describe('the reads', () => {
  it('fetchTemplates asks the exact URL and carries the counts', async () => {
    h = routeFetch({
      'GET /api/vault/library?kind=template&origin=agent&offset=0&limit=24': templatePage([templateWire(1, { origin: 'agent' })], 1, 0, 24, { agent: 1 }),
    })
    const page = await fetchTemplates({ origins: ['agent'], offset: 0, limit: 24 })
    expect(page.total).toBe(1)
    expect(page.counts).toEqual({ base: COUNTS.base, starter: COUNTS.starter, agent: 1, hiddenMock: 26, unverified: 0 })
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=template&origin=agent&offset=0&limit=24' }])
  })

  it('fetchSkills of an empty library is an empty page', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=skill&offset=0&limit=12': skillPage([], 0) })
    const page = await fetchSkills({ offset: 0, limit: 12 })
    expect(page).toMatchObject({ items: [], total: 0, offset: 0, limit: 12 })
  })
})
