import { afterEach, describe, expect, it } from 'vitest'
import { fetchAllLinks, fetchLinks, fetchNote, fetchVaultSearch, fetchVaultTree, noteName, resolveLink } from '../api/vault'
import { bodyOf, inRun, writtenWords } from '../screens/vault/words'
import { REPORT_DOC, REPORT_LINKS, REPORT_PATH, TREE } from '../test/fixtures/vault'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

let h: Harness
const serve = (table: RouteTable): Harness => (h = routeFetch(table))
afterEach(() => h?.restore())
const enc = encodeURIComponent

describe('what a note is called', () => {
  it('is its own heading, whatever it holds', () => {
    expect(noteName('Refund rules', 'a/refund.md')).toBe('Refund rules')
    expect(noteName('Charter', 'a/charter.md', 'Project charter')).toBe('Charter')
  })
  it('a name that is only a file name is written as words, or as the kind of paper it is', () => {
    expect(noteName('agent_lld', 'a/agent_lld.md', 'Agent low-level design')).toBe('Agent low-level design')
    expect(noteName('digest-spec', 'a/digest-spec.md')).toBe('Digest spec')
    expect(noteName(undefined, 'a/b/what_now.md')).toBe('What now')
  })
  it('the papers of the engine have plain names, and an object is never one', () => {
    expect(noteName('J2 run report: 20260512-140233-1a2b', 'a/report.md')).toBe('Run report')
    expect(noteName('Realization plan: a page', 'a/realization.md')).toBe('What was planned')
    expect(noteName({ name: 'x' }, 'a/plan.md')).toBe('Plan')
  })
})

describe('the tree', () => {
  it('asks once, and keeps teams, shelves, chats and what a team wrote outside a run', async () => {
    serve({ 'GET /api/vault/tree': TREE })
    const v = await fetchVaultTree()
    expect(h.calls().map((c) => c.url)).toEqual(['/api/vault/tree'])
    expect(v.teams.map((t) => [t.id, t.runs.length, t.loose.length])).toEqual([['web', 2, 1], ['ops', 1, 0]])
    expect(v.teams[0]!.runs[0]!.notes.map((n) => n.name)).toEqual(['Run report', 'The plan'])
    expect([v.templates.length, v.skills.length, v.about.length, v.chats.length, v.cut]).toEqual([1, 0, 1, 1, false])
  })
  it('an empty answer is an empty Vault; a row with no path is no note; a struck row is marked', async () => {
    serve({ 'GET /api/vault/tree': {} })
    expect(await fetchVaultTree()).toEqual({ teams: [], templates: [], skills: [], about: [], chats: [], cut: false })
    h.restore()
    serve({ 'GET /api/vault/tree': { departments: [{ ref: 'w', name: 'W', runs: [{ id: 'r', docs: [{ title: 'no path' }, { path: 'a.md', title: 'Gone away', missing: true }] }] }], truncated: true } })
    const v = await fetchVaultTree()
    expect(v.teams[0]!.runs[0]!.notes).toEqual([{ path: 'a.md', name: 'Gone away', kind: 'artifact', at: null, gone: true }])
    expect(v.cut).toBe(true)
  })
})

describe('one note', () => {
  it('reads its filing from the objects the server sends', async () => {
    serve({ [`GET /api/vault/doc?path=${enc(REPORT_PATH)}`]: REPORT_DOC })
    const n = await fetchNote(REPORT_PATH)
    expect(n).toMatchObject({ name: 'Run report', by: 'identity', team: { id: 'web', name: 'Web Design' }, run: { id: 'r1' }, cut: false })
  })
  it('its links: the resolved ones to a note, once each; with the words of those that point here', async () => {
    const twice = { ...REPORT_LINKS, outgoing: [...REPORT_LINKS.outgoing, REPORT_LINKS.outgoing[0]] }
    serve({ [`GET /api/vault/links?path=${enc(REPORT_PATH)}`]: twice })
    expect(await fetchLinks(REPORT_PATH)).toEqual({
      to: [{ path: 'departments/web/runs/r2/other.md', name: 'Other note', quote: '' }],
      from: [{ path: 'departments/web/runs/r1/plan.md', name: 'The plan', quote: 'see the report' }],
    })
  })
  it('a link name leads to a note, to nothing that can be opened, or fails', async () => {
    serve({
      'GET /api/vault/resolve?ref=Price&source=a.md': { target: { type: 'doc', path: 'p.md' } },
      'GET /api/vault/resolve?ref=web': { target: { type: 'department', ref: 'web' } },
      'GET /api/vault/resolve?ref=no': () => errorEnvelope(404, 'not_found', 'nothing named no'),
    })
    expect(await resolveLink('Price', 'a.md')).toBe('p.md')
    expect(await resolveLink('web', '')).toBeNull()
    await expect(resolveLink('no', '')).rejects.toThrow()
  })
})

describe('every link', () => {
  it('keeps only links between two notes, each once', async () => {
    const nodes = ['a', 'b', 'c'].map((id) => ({ id, type: 'note' }))
    serve({ 'GET /api/vault/graph?scope=global': { nodes: [...nodes, { id: 'ref:run:w/r', type: 'run' }], edges: [{ source: 'a', target: 'b' }, { source: 'b', target: 'a' }, { source: 'a', target: 'ref:run:w/r' }, { source: 'c', target: 'c' }, { source: 'c', target: 'gone' }] } })
    expect(await fetchAllLinks()).toEqual([['a', 'b'], ['b', 'a']])
  })
  it('are not known when the server groups very many notes by team', async () => {
    serve({ 'GET /api/vault/graph?scope=global': { clustered: true, nodes: [{ id: 'w', type: 'department', count: 6100 }], edges: [] } })
    expect(await fetchAllLinks()).toBeNull()
  })
})

describe('the search', () => {
  const doc = (filing: unknown, snippet = 'until 24 hours before') => ({ path: 'a.md', title: 'Refund rules', label: 'Refund rules', kind: 'artifact', filing, snippet, mtime: 1778562780 })
  it('asks for one page and says how many there are in all', async () => {
    serve({ 'GET /api/vault/search?q=24%20hours&offset=20&limit=20': { documents: [doc({ department: 'Studio booking', run: 'r' })], counts: { documents: 45 } } })
    expect(await fetchVaultSearch('24 hours', 20, 20)).toEqual({ total: 45, hits: [{ id: 'a.md', title: 'Refund rules', where: 'Studio booking', snippet: 'until 24 hours before', kind: 'artifact', at: 1778562780 }] })
  })
  it('never prints an object as text, and a line that is only the title is not said twice', async () => {
    serve({ 'GET /api/vault/search?q=x&offset=0&limit=20': { documents: [doc({ department: { ref: 'studio', name: 'Studio booking' }, run: { id: 'r' } }, 'Refund rules'), doc({ department: {} })] } })
    const page = await fetchVaultSearch('x', 0, 20)
    expect(page.hits.map((x) => [x.where, x.snippet])).toEqual([['Studio booking', ''], ['', 'until 24 hours before']])
    expect(JSON.stringify(page)).not.toContain('[object')
  })
})

describe('the words of a note', () => {
  const now = new Date(2026, 4, 12, 15, 37), at = new Date(2026, 4, 12, 15, 33).getTime() / 1000
  const note = { path: 'a.md', name: 'A', kind: 'artifact' as const, text: '', cut: false, at, by: 'W-3.2.1', team: null, run: null }
  it('says who wrote it and when, and leaves out what is not known', () => {
    expect(writtenWords(note, '', now)).toBe('Written by the builder of W3.2.1 today at 15:33')
    expect(writtenWords(note, 'Refund rules', now)).toBe('Written by the builder of W3.2.1 Refund rules today at 15:33')
    expect(writtenWords({ ...note, by: 'identity' }, '', now)).toBe('Written by the Chief of Staff today at 15:33')
    expect(writtenWords({ ...note, by: '', at: at - 86400 * 10 }, '', now)).toBe('Written on 2 May at 15:33')
    expect(writtenWords({ ...note, by: 'somebody', at: null }, '', now)).toBe('')
    expect(writtenWords({ ...note, kind: 'note', by: '' }, '', now)).toBe('What you want every team to know, written today at 15:33')
  })
  it('the text loses the heading that stands over it already, and no other', () => {
    expect(bodyOf('# Refund  Rules\n\nAll of it.', 'Refund rules')).toBe('\nAll of it.')
    expect(bodyOf('# J2 run report: 2026\n\nx', 'Run report')).toBe('\nx')
    expect(bodyOf('# Another\n\nx', 'Refund rules')).toBe('# Another\n\nx')
    expect(bodyOf('no heading', 'x')).toBe('no heading')
  })
  it('a file is called as its run calls it', () => expect(inRun('departments/web/runs/r1/site/plan.md')).toBe('site/plan.md'))
})
