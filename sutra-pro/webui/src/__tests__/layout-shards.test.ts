/** `npm run test:layout` runs the audit as shards (scripts/layout/shards.mjs): the pure plan is pinned here, so a split can never drop a page. */
import { describe, expect, it } from 'vitest'
import { combinedExit, concurrency, shardLabel, shardPlan } from '../../scripts/layout/shards.mjs'
import pkg from '../../package.json'

describe('the shard plan', () => {
  it('is one shard per state x theme, and together they are exactly the pages one process would audit', () => {
    const plan = shardPlan({ states: ['full', 'empty'], themes: ['dark', 'light'] })
    expect(plan.map(shardLabel)).toEqual(['full/dark', 'full/light', 'empty/dark', 'empty/light'])
    const pairs = plan.flatMap((s) => s.states.flatMap((st) => s.themes.map((th) => `${st}/${th}`))).sort()
    expect(pairs).toEqual(['empty/dark', 'empty/light', 'full/dark', 'full/light'])
  })

  it('stays ONE shard while baseline.json holds entries (a split would call an entry stale in a shard that never visits its page)', () => {
    const plan = shardPlan({ states: ['full', 'empty'], themes: ['dark', 'light'], baselineEntries: 1 })
    expect(plan).toEqual([{ states: ['full', 'empty'], themes: ['dark', 'light'] }])
  })

  it('refuses an empty selection instead of auditing nothing and passing', () => {
    expect(() => shardPlan({ states: [], themes: ['dark'] })).toThrow()
    expect(() => shardPlan({ states: ['full'], themes: [] })).toThrow()
  })

  it('is what npm run test:layout runs, with both states', () => {
    expect(pkg.scripts['test:layout']).toBe('node scripts/layout/run-parallel.mjs --state=full,empty')
  })
})

describe('how many shards run at once', () => {
  it('is one per CPU, never more than the shards, never fewer than one, and LAYOUT_JOBS overrides', () => {
    expect(concurrency({ shards: 4, cpus: 8 })).toBe(4)
    expect(concurrency({ shards: 4, cpus: 2 })).toBe(2)
    expect(concurrency({ shards: 4, cpus: 0 })).toBe(1)
    expect(concurrency({ shards: 4, cpus: 8, asked: 1 })).toBe(1)
    expect(concurrency({ shards: 4, cpus: 8, asked: 99 })).toBe(4)
    expect(concurrency({ shards: 4, cpus: 8, asked: Number.NaN })).toBe(4)
  })
})

describe('the exit status of the run', () => {
  it('is a harness error over findings over a pass, and a shard that did not exit is an error', () => {
    expect(combinedExit([0, 0, 0, 0])).toBe(0)
    expect(combinedExit([0, 1, 0, 0])).toBe(1)
    expect(combinedExit([0, 1, 2, 0])).toBe(2)
    expect(combinedExit([0, null, 0, 0])).toBe(2)
  })
})
