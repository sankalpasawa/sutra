import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { COUNTS, libraryPage, wireSkill } from '../test/fixtures/library'
import { fetchSkills, isNewToday, libraryUrl, mapSkill } from '../api/libraryItems'

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

// D785: the template kind, its origin filter and mapTemplate went with the template library's read side; only skills are asked for.
describe('libraryUrl', () => {
  it('is the one canonical URL, with the search only when it is set', () => {
    expect(libraryUrl({ kind: 'skill', q: 'prd', offset: 24, limit: 24 })).toBe('/api/vault/library?kind=skill&q=prd&offset=24&limit=24')
    expect(libraryUrl({ kind: 'skill', offset: 0, limit: 24 })).toBe('/api/vault/library?kind=skill&offset=0&limit=24')
    expect(libraryUrl({ kind: 'skill', q: '  ', offset: 0, limit: 12 })).toBe('/api/vault/library?kind=skill&offset=0&limit=12')
  })

  it('encodes the search text', () => {
    expect(libraryUrl({ kind: 'skill', q: 'a b&c', offset: 0, limit: 24 })).toBe('/api/vault/library?kind=skill&q=a%20b%26c&offset=0&limit=24')
  })
})

describe('mapping', () => {
  it('a skill carries its reuse count and its time', () => {
    expect(mapSkill(wireSkill(1, 1, { reused: 3, mtime: 5 }))).toMatchObject({ reused: 3, mtime: 5 })
    expect(mapSkill(wireSkill(1, 1, { reused: -1, mtime: null }))).toMatchObject({ reused: 0, mtime: null })
    expect(mapSkill(wireSkill(1, 1, { made_by: { run: '  ' } }))?.madeBy).toBeNull()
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
  it('fetchSkills asks the exact URL and maps the counts', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=skill&q=prd&offset=0&limit=24': libraryPage('skill', [wireSkill(1, 1), wireSkill(2, 1)], 2, 0, 24, { agent: 2 }) })
    const page = await fetchSkills({ q: 'prd', offset: 0, limit: 24 })
    expect(page.total).toBe(2)
    expect(page.counts).toEqual({ agent: 2, unverified: COUNTS.unverified })
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=skill&q=prd&offset=0&limit=24' }])
  })

  it('fetchSkills asks kind=skill', async () => {
    h = routeFetch({ 'GET /api/vault/library?kind=skill&offset=12&limit=12': libraryPage('skill', [], 0, 12, 12) })
    const page = await fetchSkills({ offset: 12, limit: 12 })
    expect(page).toMatchObject({ items: [], total: 0, offset: 12, limit: 12 })
  })
})
