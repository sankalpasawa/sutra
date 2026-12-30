import { describe, expect, it } from 'vitest'
import type { Note, NoteKind, Shelves } from '../api/vault'
import { vaultMap } from '../screens/vault/tree'
import type { Branch } from '../screens/vault/tree'
import { degree, drawn, lit, wholeWords } from '../screens/vault/whole'

const now = new Date(2026, 4, 12, 15, 37), at = (d: number, h = 10): number => new Date(2026, 4, d, h, 2).getTime() / 1000
const note = (path: string, kind: NoteKind = 'artifact', when = at(12)): Note => ({ path, name: path, kind, at: when, gone: false })
const shelves = (more: Partial<Shelves> = {}): Shelves => ({
  teams: [
    { id: 'studio', name: 'Studio', runs: [{ id: 'r1', title: 'First', at: at(2), notes: [note('s1', 'artifact', at(2))] }, { id: 'r2', title: 'Second', at: at(12, 14), notes: [note('s2'), note('s3')] }], loose: [] },
    { id: 'words', name: 'Words', runs: [{ id: 'r1', title: '', at: at(11), notes: [note('w1', 'artifact', at(11))] }], loose: [] },
    { id: 'pages', name: 'Pages', runs: [{ id: 'r1', title: '', at: at(11), notes: [note('p1', 'artifact', at(11))] }], loose: [note('p2', 'file', at(10))] },
    { id: 'idle', name: 'Idle', runs: [], loose: [] },
  ],
  templates: [note('t1', 'template')], skills: [], about: [note('n1', 'note')], chats: [{ id: 'r2', title: 'Studio', at: at(12), notes: [note('c1', 'transcript')] }], cut: false, ...more,
})
const site = { id: 'prj', name: 'Website' }, projectOf = new Map([['studio', null], ['words', site], ['pages', site]])
const names = (list: readonly Branch[]): string[] => list.map((b) => `${b.name} ${b.n}`)

describe('the tree of the Vault', () => {
  const map = vaultMap(shelves(), projectOf, now)
  it('the newest project first; the teams of one project stand in it; an empty team is left out', () => {
    expect(names(map.projects)).toEqual(['Studio 3', 'Website 3'])
    expect(names(map.projects[1]!.kids)).toEqual(['Words 1', 'Pages 2'])
    expect(names(map.others)).toEqual(['About you 1', 'Library 1', 'Chats 1'])
  })
  it('runs are called by their day, the newest first; the only run of a team is no line of its own', () => {
    expect(names(map.projects[0]!.kids)).toEqual(['today, 14:02 2', '2 May 1'])
    expect(map.projects[1]!.kids[1]!.kids.map((k) => k.key)).toEqual(['p1', 'p2'])
  })
  it('two runs of one day say their hour', () => {
    const two = vaultMap(shelves({ teams: [{ id: 'a', name: 'A', loose: [], runs: [{ id: '1', title: '', at: at(2, 9), notes: [note('x')] }, { id: '2', title: '', at: at(2, 11), notes: [note('y')] }] }] }), null, now)
    expect(names(two.projects[0]!.kids)).toEqual(['2 May, 11:02 1', '2 May, 09:02 1'])
  })
  it('knows of every note where it stands and what is above it', () => {
    expect(map.at.get('s1')).toMatchObject({ place: { name: 'Studio', project: true }, above: ['team:studio', 'run:studio/r1'] })
    expect(map.at.get('w1')!.above).toEqual(['project:prj', 'team:words'])
    expect(map.at.get('t1')!.place.project).toBe(false)
  })
  it('two notes of one name in one run say their file; those that are gone are one line that is not counted', () => {
    const twin = (path: string): Note => ({ ...note(path), name: 'Report' })
    const m = vaultMap(shelves({ teams: [{ id: 'a', name: 'A', loose: [], runs: [{ id: '1', title: '', at: null, notes: [twin('x/a.md'), twin('x/b.md'), { ...note('z'), gone: true }] }] }] }), null, now)
    expect(names(m.projects[0]!.kids)).toEqual(['Report (a.md) 1', 'Report (b.md) 1', '1 is no longer on the disk 0'])
    expect(m.projects[0]!.kids[2]!.kids.map((b) => b.name)).toEqual(['z'])
    expect(m.projects[0]!.n).toBe(2)
  })
  it('without the answer about projects each team stands for itself', () => {
    expect(vaultMap(shelves(), null, now).projects.map((b) => b.name)).toEqual(['Studio', 'Words', 'Pages'])
  })
})

describe('the page with every link', () => {
  const map = vaultMap(shelves(), projectOf, now)
  const across = [['s1', 's2'], ['s2', 'w1']] as const
  it('draws the projects; a shelf comes with them once a note of it is linked; a chat never does', () => {
    expect(drawn(map, across).map((s) => [s.name, s.notes.length])).toEqual([['Studio', 3], ['Website', 3]])
    expect(drawn(map, [['s1', 't1']]).map((s) => s.name)).toEqual(['Studio', 'Website', 'Library'])
  })
  it('says how things stand from the links themselves', () => {
    const sets = drawn(map, across)
    expect(wholeWords(map, sets, across)).toBe('6 notes, linked across 2 projects.')
    expect(wholeWords(map, sets, [['s1', 's2']])).toBe('6 notes in 2 projects, with 1 link between them.')
    expect(wholeWords(map, sets, [])).toBe('6 notes in 2 projects, and no link between them yet.')
  })
  it('filters by words, by project and by kind, and null means nothing is filtered', () => {
    const sets = drawn(map, across), f = { text: '', place: '', kind: '' as const }
    expect(lit(map, sets, f)).toBeNull()
    expect(lit(map, sets, { ...f, text: 'S' })!.map((n) => n.path).sort()).toEqual(['s1', 's2', 's3'])
    expect(lit(map, sets, { ...f, kind: 'file' })!.map((n) => [n.path, n.where])).toEqual([['p2', 'Website']])
    expect(lit(map, sets, { ...f, place: 'team:studio', text: 'w' })).toEqual([])
  })
  it('counts the notes a note is linked with, each once, and those that name it', () => {
    expect(degree(across, 's2')).toEqual({ all: 2, from: 1 })
    expect(degree([['a', 'b'], ['b', 'a']], 'a')).toEqual({ all: 1, from: 1 })
  })
})
