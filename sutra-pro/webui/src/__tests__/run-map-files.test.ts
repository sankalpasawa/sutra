import { describe, expect, it } from 'vitest'
import { parseRunMap } from '../api/runMap'
import type { MapGroup, MapWorkflow } from '../api/runMap'
import { MOST, fold, itemsOf, layOpen } from '../screens/team/map/files'
import type { Laid } from '../screens/team/map/files'
import { frameOf } from '../screens/team/map/frame'
import { buildNest, through } from '../screens/team/map/nest'
import type { Nest } from '../screens/team/map/nest'
import { circlesOf, filesLine, sentenceOf, wordOf } from '../screens/team/map/words'
import type { Hand } from '../screens/team/run/hands'

const flow = (id: string, o: Partial<MapWorkflow> = {}): MapWorkflow => ({
  id, name: `Name of ${id}`, status: 'done', box: '', atoms: 'closed', checks: { passed: 3, run: 3 }, reads: [], out: [], purpose: '', covers: [], method: '', stage: 'build', cycle: 1, later: '', revises: '', plans: [], files: [], given: [], ...o,
})
const made = (...paths: string[]) => paths.map((path) => ({ path, size: 10, t: '' }))
const nestOf = (workflows: MapWorkflow[], groups: MapGroup[] = []): Nest => buildNest({ workflows, groups }, 'The run', { busy: new Set(), asks: new Set(), live: false })
const FRAME = frameOf(1024, 593)
const open = (nest: Nest, id: string, o: { far?: boolean; hot?: string; picked?: string; charter?: string } = {}): Laid => {
  const node = nest.byId.get(id)!
  return layOpen({ node, through: through(nest, node), yOf: () => 0, charter: 'charter.md', far: false, hot: '', picked: '', at: FRAME.files, ...o })
}
const nobody: ReadonlyMap<string, Hand> = new Map()

/** W-1 makes two files; W-2 reads one of them by name, W-3 only says that it read W-1. */
const three = nestOf([
  flow('W-1', { files: made('src/rates.ts', 'src/hours.ts') }),
  flow('W-2', { reads: ['W-1'], given: ['src/rates.ts'], files: made('src/pay.ts') }),
  flow('W-3', { reads: ['W-1'], status: 'registered', checks: { passed: 0, run: 0 }, atoms: 'open' }),
])

describe('the files of a circle, laid open', () => {
  it('what it was made from stands at the left, its own files on its edge, who reads them at the right', () => {
    const one = open(three, 'W-1')
    expect(one.own.map((o) => o.name)).toEqual(['rates.ts', 'hours.ts'])
    expect(one.right.map((r) => [r.tag, r.sub])).toEqual([
      ['W2', 'made pay.ts'],
      ['W3', 'will read W1, which file is not recorded'],
    ])
    expect(open(three, 'W-2').left.map((r) => [r.name, r.tag, r.sub])).toEqual([['rates.ts', 'W1', 'Name of W-1']])
  })

  it('without a named file it says so, and draws no diamond for it', () => {
    const left = open(three, 'W-3')
    expect(left.left.map((r) => [r.kind, r.name, r.sub])).toEqual([['flow', 'Name of W-1', 'which file is not recorded']])
    expect(left.open.diamonds).toEqual([])
  })

  it('a workflow that has made nothing yet names the files of its plan, open and with nothing to press', () => {
    const plan = { status: 'registered', checks: { passed: 0, run: 0 }, atoms: 'open' }
    const nest = nestOf([
      flow('W-1', { files: made('a.md') }), flow('W-2', { ...plan, reads: ['W-1'], given: ['a.md'], plans: ['src/b.ts'] }), flow('W-3', { ...plan, reads: ['W-1'], given: ['a.md'], plans: ['c.ts', 'c.css'] }),
      flow('W-4', { reads: ['W-1'], given: ['a.md'], plans: ['d.ts'], files: made('d2.ts') }), flow('W-5', { reads: ['W-1'], given: ['a.md'], plans: ['e.ts'] }),
    ])
    expect(open(nest, 'W-1').right.map((r) => r.sub)).toEqual(['will make b.ts', 'will make 2 files', 'made d2.ts', 'has made no file yet'])
    const b = open(nest, 'W-2')
    expect(b.own.map((o) => [o.name, o.will])).toEqual([['b.ts', true]])
    expect(b.open.diamonds.map((d) => d.made)).toEqual([true, false])
    expect(sentenceOf(nest.byId.get('W-2')!, through(nest, nest.byId.get('W-2')!), '').h1).toBe('Name of W-2 will make b.ts.')
    expect(circlesOf(nest.root, nobody).kids[1]!.files).toBe(0)
  })

  it('a line to what has not started is broken, the others are whole', () => {
    const { lines } = open(three, 'W-1').open
    expect(lines.filter((l) => l.dash)).toHaveLength(1)
    expect(lines.filter((l) => !l.dash)).toHaveLength(2) // the Charter to W1, and W1 to W2
  })

  it('what reads no other workflow was made from the Charter; without a Charter nothing is claimed', () => {
    expect(open(three, 'W-1').left.map((r) => [r.kind, r.name])).toEqual([['charter', 'The Charter']])
    expect(open(three, 'W-1', { charter: '' }).left).toEqual([])
  })

  it('a pressed file keeps its readers lit, the others fade; a pointed row lights its line only', () => {
    const picked = open(three, 'W-1', { picked: 'src/rates.ts' })
    expect(picked.right.map((r) => r.lit)).toEqual(['', 'off'])
    expect(picked.own.map((o) => o.lit)).toEqual(['on', 'off'])
    const hot = open(three, 'W-1', { hot: 'q W-3' })
    expect(hot.right.map((r) => r.lit)).toEqual(['off', 'on'])
  })

  const many = nestOf([flow('W-1', { files: made('a.md', 'b.md', 'c.md', 'd.md', 'e.md') }), ...Array.from({ length: 11 }, (_, i) => flow(`W-${i + 2}`, { reads: ['W-1'], given: [i % 2 ? 'a.md' : 'e.md'] }))])
  it('never more than six on a side: the rest is "and 6 more", and nobody is lost', () => {
    const { right, own } = open(many, 'W-1')
    expect(right).toHaveLength(MOST)
    expect(right[MOST - 1]).toMatchObject({ kind: 'more', name: 'and 6 more' })
    expect(own.map((o) => o.name)).toEqual(['a.md', 'b.md', 'c.md', 'and 2 more'])
    expect(open(many, 'W-1', { far: true }).right).toHaveLength(11)
    expect(open(many, 'W-1', { far: true }).open.links).toHaveLength(11)
  })

  it('more than six are put together by the circle they lie in', () => {
    const nest = nestOf([flow('W-1', { files: made('a.md') }), ...Array.from({ length: 8 }, (_, i) => flow(`W-2.${i + 1}`, { reads: ['W-1'], given: ['a.md'] }))], [
      { id: 'in:x', name: 'Booking', workflow: 'W-2.1', holds: Array.from({ length: 8 }, (_, i) => `W-2.${i + 1}`) },
    ])
    const node = nest.byId.get('W-1')!, outs = itemsOf(node, through(nest, node)).outs
    expect(outs).toHaveLength(8)
    expect(fold(outs, node).map((g) => [g.node?.name, g.items.length])).toEqual([['Booking', 8]])
    expect(open(nest, 'W-1').right.map((r) => r.sub)).toEqual(['8 workflows in it'])
  })

  it('every row, line and file stays inside the picture, from a small window to a large one', () => {
    for (const w of [560, 720, 768, 1024, 1280, 1600]) {
      const at = frameOf(w, 593), node = many.byId.get('W-1')!
      const { right, own } = layOpen({ node, through: through(many, node), yOf: () => 0, charter: '', far: false, hot: '', picked: '', at: at.files })
      for (const r of [...right, ...own]) {
        expect(r.y).toBeGreaterThan(20)
        expect(r.y).toBeLessThan(at.scene - 20)
      }
      expect(at.files.from).toBeGreaterThan(0)
      expect(at.files.to).toBeLessThan(w)
    }
  })
})

describe('what the Map says', () => {
  it('counts the readers that still count: a replaced workflow reads no more', () => {
    const nest = nestOf([flow('W-1', { files: made('a.md') }), flow('W-2', { reads: ['W-1'], status: 'superseded', later: 'W-3' }), flow('W-3', { reads: ['W-1'], revises: 'W-2', cycle: 4 })])
    const node = nest.byId.get('W-1')!
    expect(sentenceOf(node, through(nest, node), '')).toEqual({ h1: 'Name of W-1 made a.md.', sub: '1 other workflow reads it.' })
    expect(filesLine(node, through(nest, node), true)).toBe('1 file, read by 1')
    expect(wordOf(nest.byId.get('W-2')!, nobody)).toBe('replaced by W3')
  })

  it('of the versions of one work only the newest speaks: which fix it is, or what is wrong with it; the others name the one that took over', () => {
    const versions = (last: Partial<MapWorkflow>): string[] => {
      const nest = nestOf([flow('W-1'), flow('W-5', { revises: 'W-1', cycle: 3 }), flow('W-9', { revises: 'W-1', cycle: 4, ...last }), flow('W-2')])
      return ['W-1', 'W-5', 'W-9', 'versions:W-9'].map((id) => wordOf(nest.byId.get(id)!, nobody))
    }
    expect(versions({})).toEqual(['replaced by W9', 'replaced by W9', 'fix in round 4', 'done'])
    expect(versions({ checks: { passed: 1, run: 3 } })).toEqual(['replaced by W9', 'replaced by W9', '2 checks failed', '2 checks failed'])
    expect(versions({ status: 'registered' }).slice(2)).toEqual(['not started', 'not started'])
  })

  it('a run without recorded files has no diamonds and no word about files', () => {
    const nest = nestOf([flow('W-1'), flow('W-2')])
    expect(circlesOf(nest.root, nobody).kids.every((k) => k.files === 0)).toBe(true)
    expect(filesLine(nest.root, through(nest, nest.root), true)).toBe('')
    expect(filesLine(nest.byId.get('W-1')!, through(nest, nest.byId.get('W-1')!), true)).toBe('')
  })

  it('"so far" only while the run goes on', () => {
    expect(filesLine(three.root, through(three, three.root), false)).toBe('3 files so far')
    expect(filesLine(three.root, through(three, three.root), true)).toBe('3 files')
  })

  it('while the work is planned no circle says "not started"', () => {
    expect(circlesOf(three.root, nobody, true).kids.map((k) => k.word)).toEqual(['', '', ''])
  })
})

describe('where things stand on the Map', () => {
  it('the circles, the card and the row of functions share the room at every width', () => {
    for (let w = 360; w <= 2000; w += 20) {
      const f = frameOf(w, 593)
      expect(f.faces[0]!).toBeGreaterThan(f.you + 24)
      expect(f.faces[4]!).toBeLessThan(w - f.band.right)
      expect(f.faces[1]! - f.faces[0]!).toBeGreaterThan(36)
      expect(w - f.inset.left - f.inset.right).toBeGreaterThan(230)
    }
  })
  it('the card folds in a narrow window, and the files lie open only where there is room', () => {
    expect([frameOf(719, 500).folded, frameOf(720, 500).folded]).toEqual([true, false])
    expect([frameOf(559, 500).near, frameOf(560, 500).near]).toEqual([false, true])
  })
})

describe('GET /api/map', () => {
  it('refuses an answer that is not map/1, or has no list of nodes', () => {
    const map = { schema: 'map/1', nodes: [], workflows: [{ id: 'W-1', files: [{ path: 'a.md' }, {}], given: ['b.md', 3], plans: ['a.md', 'c.md', 4] }] }
    for (const bad of [{ ...map, schema: 'map/2' }, { schema: 'map/1' }, 'map/1', null]) expect(parseRunMap(bad)).toBeNull()
    expect(parseRunMap(map)?.workflows[0]).toMatchObject({ id: 'W-1', name: 'W-1', files: [{ path: 'a.md', size: null, t: '' }], given: ['b.md'], later: '', revises: '', plans: ['a.md', 'c.md'] })
  })
})
