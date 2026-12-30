import { describe, expect, it } from 'vitest'
import type { MapGroup, MapWorkflow } from '../api/runMap'
import { CROWD, around, buildNest, enter, flowsIn, isMade, leave, pathTo, stateOfKids, through } from '../screens/team/map/nest'
import type { Nest, NestNode, Now } from '../screens/team/map/nest'
import { wordOf } from '../screens/team/map/words'
import { standsNow } from '../screens/team/side/words'

const flow = (id: string, o: Partial<MapWorkflow> = {}): MapWorkflow => ({
  id, name: `Name of ${id}`, status: 'done', box: '', atoms: 'closed', checks: { passed: 3, run: 3 }, reads: [], out: [], purpose: '', covers: [], method: '', stage: 'build', cycle: 1, later: '', revises: '', plans: [], files: [], given: [], ...o,
})
const file = (path: string) => ({ path, size: 10, t: '' })
const quiet: Now = { busy: new Set(), asks: new Set(), live: false }
const nestOf = (workflows: MapWorkflow[], groups: MapGroup[] = [], now: Now = quiet): Nest => buildNest({ workflows, groups }, 'The run', now)
const names = (nodes: readonly NestNode[]): string[] => nodes.map((n) => n.id)

/** Records as a run could leave them, and as a broken one could: links to workflows that do not exist, to themselves, and round in a circle. */
function randomRun(seed: number): { workflows: MapWorkflow[]; groups: MapGroup[]; now: Now } {
  let a = seed * 2654435761
  const rnd = (n: number): number => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % n
  }
  const n = rnd(4) === 0 ? 41 + rnd(160) : rnd(40)
  const id = (i: number): string => `W-${i + 1}`
  const any = (): string => id(rnd(n + 1)) // sometimes one that is not there
  const pick = (k: number, of: () => string): string[] => [...new Set(Array.from({ length: rnd(k + 1) }, of))]
  const status = ['done', 'done', 'done', 'failed', 'registered', 'held', 'superseded', 'running', '']
  const workflows = Array.from({ length: n }, (_, i) => {
    const run = rnd(9)
    return flow(id(i), {
      status: status[rnd(status.length)], atoms: ['closed', 'closed', 'verify_failed', 'open', 'abandoned', ''][rnd(6)], checks: { run, passed: rnd(3) ? run : rnd(run + 1) },
      unbuilt: rnd(9) === 0, awaitsRealRun: rnd(6) === 0, stage: ['build', 'build', 'design', 'security', ''][rnd(5)], later: rnd(8) ? '' : any(), revises: rnd(8) ? '' : any(),
      files: pick(3, () => `f${rnd(30)}.py`).map(file), given: pick(3, () => `f${rnd(30)}.py`), reads: pick(4, any),
    })
  })
  const groups = Array.from({ length: rnd(4) }, (_, i) => ({ id: `in:${i}`, name: `Group ${i}`, workflow: any(), holds: pick(5, any) }))
  return { workflows, groups, now: { live: rnd(2) === 0, busy: new Set(pick(3, any)), asks: new Set(pick(2, any)) } }
}
const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1)
const everyNode = (n: NestNode): NestNode[] => [n, ...n.kids.flatMap(everyNode)]

/** What a rule finds wrong in 400 random runs, one line per fault. One assertion per rule: a fault names its run, and the check stays fast. */
function faultsOf(rule: (r: ReturnType<typeof randomRun>, nest: Nest, wrong: (what: string) => void) => void): string[] {
  const faults: string[] = []
  for (const s of SEEDS) {
    const r = randomRun(s)
    rule(r, nestOf(r.workflows, r.groups, r.now), (what) => faults.push(`run ${s}: ${what}`))
  }
  return faults
}
const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n')
const leaves = (n: NestNode): NestNode[] => flowsIn(n).filter((x) => x.kind === 'flow')

describe('the circles tell the truth about the run', () => {
  it('each workflow of the record is one circle, exactly once, whatever the record says', () => {
    expect(
      faultsOf((r, { root, byId }, wrong) => {
        if (!same(names(leaves(root)), r.workflows.map((w) => w.id))) wrong(`circles ${names(leaves(root))}`)
        const all = everyNode(root)
        if (new Set(names(all)).size !== all.length || byId.size !== all.length) wrong('two circles share a name, or one is out of reach')
      }),
    ).toEqual([])
  })

  it('green means built and no check failed, for a workflow and for everything it is part of', () => {
    expect(
      faultsOf((r, { root }, wrong) => {
        for (const n of everyNode(root)) {
          const w = n.flow
          if (n.kind === 'flow' && w) {
            if (n.state === 'done' && !(w.status === 'done' && w.checks.passed === w.checks.run && w.atoms !== 'verify_failed' && !w.awaitsRealRun)) wrong(`${w.id} is green`)
            const failed = (w.status === 'failed' && !w.unbuilt) || w.atoms === 'verify_failed' || w.checks.passed < w.checks.run
            // it stays red while a builder fixes it
            if (failed && !w.unbuilt && !w.later && w.status !== 'superseded' && !r.now.asks.has(w.id) && n.state !== 'bad') wrong(`${w.id} failed and says ${n.state}`)
            if (!r.now.live && n.state === 'live') wrong(`${w.id} is at work in a run that ended`)
          } else if (n.kind === 'versions') {
            if (n.state !== n.kids.find((k) => k.id === w?.id)?.state) wrong(`${n.id} does not say what its newest version says`)
          } else if (n.state === 'done' && !n.kids.every((k) => k.state === 'done' || k.state === 'off')) wrong(`${n.id} is green over ${n.kids.map((k) => k.state)}`)
        }
      }),
    ).toEqual([])
  })

  it('what needs you speaks first for a circle, then what failed, then what is at work', () => {
    const says = (...states: Array<NestNode['state']>): string => stateOfKids(states.map((state) => ({ state }) as NestNode))
    expect([says('done', 'live', 'bad', 'ask'), says('next', 'live', 'bad'), says('next', 'stop', 'live'), says('next', 'stop'), says('done', 'off'), says('off')]).toEqual(['ask', 'bad', 'live', 'stop', 'done', 'off'])
  })

  it('what was at work when the run was stopped is stopped and not failed, and counts no more when another workflow did its work', () => {
    const cut = { status: 'failed', stopped: true, checks: { passed: 0, run: 0 } }
    const run = (state: string, ...more: MapWorkflow[]): Nest => buildNest({ workflows: [flow('W-1'), flow('W-4', { ...cut, later: more[0]?.id ?? '' }), ...more], groups: [], state }, 'The run', quiet)
    const says = (n: Nest): unknown => [n.root.state, `${n.root.done} of ${n.root.total}`, wordOf(n.byId.get('W-4')!, new Map()), standsNow(n.byId.get('W-4')!, undefined, [], 0)]
    expect(says(run('Stopped: stopped on request'))).toEqual(['stop', '1 of 2', 'stopped', 'The work on it was stopped. It can go on from there.'])
    expect(says(run('Done: the product is workable.', flow('W-5', { cycle: 2 })))).toEqual(['done', '2 of 2', 'replaced by W5', 'W5 took its place.'])
    // several did its work together: no single one is named
    expect(says(run('Done: the product is workable.'))).toEqual(['done', '1 of 1', 'not needed', 'It is not needed any more.'])
    expect(says(run('Done with open items: the hours are missing.'))).toEqual(['stop', '1 of 2', 'stopped', 'The work on it was stopped. It can go on from there.'])
  })

  it('a circle counts the workflows that still count, and says how many are built', () => {
    expect(
      faultsOf((_, { root }, wrong) => {
        for (const n of everyNode(root)) {
          const l = leaves(n)
          if (n.total !== l.filter((x) => x.state !== 'off').length || n.done !== l.filter((x) => x.state === 'done').length) wrong(`${n.id} says ${n.done} of ${n.total}`)
        }
      }),
    ).toEqual([])
  })

  it('a circle never holds only one: there is nothing to step into that shows no more', () => {
    expect(faultsOf((_, { root }, wrong) => everyNode(root).forEach((n) => n.kind !== 'run' && n.kids.length === 1 && wrong(n.id)))).toEqual([])
  })

  it('a workflow lies in one circle with all that took its place or fixed it, and the newest that still counts speaks for them', () => {
    expect(
      faultsOf((r, { byId }, wrong) => {
        const holder = (id: string): string | undefined => byId.get(id)?.parent?.id
        for (const w of r.workflows)
          for (const other of [w.later, w.revises])
            if (other !== w.id && byId.has(other) && !(holder(w.id)?.startsWith('versions:') && holder(w.id) === holder(other))) wrong(`${w.id} and ${other} lie apart`)
        for (const n of byId.values())
          if (n.kind === 'versions') {
            const counts = n.kids.filter((k) => k.state !== 'off'), last = (counts.length ? counts : n.kids).map((k) => Number(k.id.slice(2))).sort((a, b) => a - b).pop()
            if (n.flow?.id !== `W-${last}`) wrong(`${n.id} is told by ${n.flow?.id}, the newest is W-${last}`)
          }
      }),
    ).toEqual([])
  })

  it('files, makers and readers are those of the record', () => {
    expect(
      faultsOf((r, nest, wrong) => {
        const by = new Map(r.workflows.map((w) => [w.id, w]))
        const rec = (id: string): MapWorkflow => by.get(id) as MapWorkflow
        for (const n of everyNode(nest.root)) {
          const mine = new Set(names(leaves(n))), t = through(nest, n)
          if (!same(t.made.map((f) => `${f.by.id} ${f.path}`), [...mine].flatMap((id) => rec(id).files.map((f) => `${id} ${f.path}`)))) wrong(`${n.id}: the files it made`)
          const paths = new Set(t.made.map((f) => f.path))
          const reads = r.workflows.filter((w) => !mine.has(w.id) && (w.given.some((p) => paths.has(p)) || w.reads.some((id) => mine.has(id))))
          if (!same(names(t.readers.map((x) => x.node)), reads.map((w) => w.id))) wrong(`${n.id}: who reads it`)
          for (const x of t.readers) if (!same(x.files, rec(x.node.id).given.filter((p) => paths.has(p)))) wrong(`${n.id}: what ${x.node.id} reads of it`)
          // every file or workflow outside that one inside was given or read, and nothing else
          const from = new Set<string>()
          for (const id of mine) {
            const named = new Set(rec(id).given.flatMap((p) => r.workflows.filter((w) => w.id !== id && w.files.some((f) => f.path === p)).map((w) => (mine.has(w.id) || from.add(`${w.id} ${p}`), w.id))))
            for (const x of rec(id).reads) if (by.has(x) && !mine.has(x) && !named.has(x)) from.add(`${x} `)
          }
          if (!same(t.from.map((f) => `${f.by.id} ${f.path}`), [...from])) wrong(`${n.id}: what it was made from`)
        }
      }),
    ).toEqual([])
  })
})

describe('where you stand', () => {
  it('stepping in lands on the circle you named, and an unknown name leaves you where you are', () => {
    expect(
      faultsOf((_, nest, wrong) => {
        for (const n of everyNode(nest.root)) {
          if (enter(nest, nest.root, n.id) !== n || enter(nest, n, 'W-none') !== n) wrong(n.id)
          const path = pathTo(n)
          if (path[0] !== nest.root || path[path.length - 1] !== n || path.slice(1).some((p, i) => !path[i]?.kids.includes(p))) wrong(`the way to ${n.id}`)
        }
      }),
    ).toEqual([])
  })

  it('stepping out goes one circle out at a time, reaches the whole run, and stays there', () => {
    expect(
      faultsOf((_, nest, wrong) => {
        for (const n of everyNode(nest.root)) {
          const way = [n]
          while (way.length < 9 && way[way.length - 1] !== nest.root) way.push(leave(way[way.length - 1] as NestNode))
          if (names(way).reverse().join() !== names(pathTo(n)).join() || leave(nest.root) !== nest.root) wrong(`out of ${n.id}: ${names(way)}`)
        }
      }),
    ).toEqual([])
  })
})

describe('the way to a workflow that is opened', () => {
  it('the circles come to the one that shows it beside others; you stay when you stand in it, and when nobody knows it', () => {
    expect(
      faultsOf((_, nest, wrong) => {
        const all = everyNode(nest.root)
        for (const [i, n] of all.entries()) {
          const at = all[(i * 7 + 3) % all.length] as NestNode, to = around(nest, at, n.id)
          if (pathTo(at).includes(n) ? to !== at : !to.kids.includes(n)) wrong(`from ${at.id} to ${n.id}: ${to.id}`)
          if (around(nest, at, 'W-none') !== at) wrong(`from ${at.id} to nowhere`)
        }
      }),
    ).toEqual([])
  })
})

describe('what lies in what', () => {
  it('a workflow lies with the one that took its place and the one that fixed it, and the newest speaks for them', () => {
    const nest = nestOf([flow('W-1', { status: 'superseded', later: 'W-3', checks: { passed: 0, run: 0 } }), flow('W-2'), flow('W-3', { cycle: 2 }), flow('W-4', { cycle: 4, revises: 'W-3', status: 'running' })], [], { ...quiet, live: true, busy: new Set(['W-4']) })
    expect(names(nest.root.kids)).toEqual(['versions:W-4', 'W-2'])
    const v = nest.root.kids[0] as NestNode
    expect([v.tag, v.state, names(v.kids), v.kids.map((k) => k.state)]).toEqual(['W4', 'live', ['W-1', 'W-3', 'W-4'], ['off', 'off', 'live']])
    expect(v.kids.map((k) => k.flow?.later)).toEqual(['W-3', 'W-4', ''])
    expect([v.done, v.total]).toEqual([0, 1])
  })

  it('a piece of work counts once, as its newest version stands: a check that failed on the way is put right by the fix', () => {
    const nest = nestOf([flow('W-1'), flow('W-2', { checks: { passed: 1, run: 4 } }), flow('W-3', { revises: 'W-2', cycle: 2, status: 'failed', checks: { passed: 0, run: 1 } }), flow('W-4', { revises: 'W-3', cycle: 3 })])
    expect([nest.root.state, nest.root.done, nest.root.total]).toEqual(['done', 2, 2])
    const v = nest.byId.get('versions:W-4')!
    expect([v.state, v.done, v.total, v.kids.map((k) => k.state)]).toEqual(['done', 1, 1, ['off', 'off', 'done']])
  })

  it('a fault that nobody put right stays red, until the run is finished: then what the engine took as built is built', () => {
    const flows = [flow('W-1'), flow('W-2', { checks: { passed: 11, run: 13 } }), flow('W-3', { status: 'failed', checks: { passed: 0, run: 1 } })]
    const as = (state: string): string[] => buildNest({ workflows: flows, groups: [], state }, 'The run', quiet).root.kids.map((n) => n.state)
    expect(as('Stopped')).toEqual(['done', 'bad', 'bad'])
    expect(as('Done with open items')).toEqual(['done', 'done', 'bad'])
  })

  it('a workflow that is built and waits for its run with your real data is not finished: no green, not counted, and nobody has to build at it', () => {
    const words = 'built, waits for its run with your real data'
    const waits = { awaitsRealRun: true }
    const nest = nestOf([flow('W-1'), flow('W-2', waits), flow('W-3', waits), flow('W-4', { ...waits, revises: 'W-3' }), flow('W-5', { ...waits, checks: { passed: 1, run: 2 } }), flow('W-6', { ...waits, status: 'registered' })])
    expect(['W-1', 'W-2', 'versions:W-4', 'W-5', 'W-6'].map((id) => nest.byId.get(id)!).map((n) => [n.state, n.says, isMade(n)])).toEqual([
      ['done', undefined, true], ['next', words, true], ['next', words, true], ['bad', undefined, false], ['next', undefined, false],
    ])
    expect([nest.root.done, nest.root.total]).toEqual([1, 5])
    // a fix that is built does not make the run of what it fixes with real data happen; one that took its place does
    const fixed = nestOf([flow('W-1', waits), flow('W-2', { revises: 'W-1' }), flow('W-3', { ...waits, status: 'superseded', later: 'W-4' }), flow('W-4')])
    expect(['versions:W-2', 'versions:W-4'].map((id) => fixed.byId.get(id)!.state)).toEqual(['next', 'done'])
    expect([fixed.root.done, fixed.root.total]).toEqual([1, 2])
    // a run that is finished keeps it open too
    const over = buildNest({ workflows: [flow('W-1'), flow('W-2', waits)], groups: [], state: 'Done with open items' }, 'The run', quiet)
    expect([over.root.state, over.root.done, over.byId.get('W-2')!.says]).toEqual(['next', 1, words])
  })

  it('a workflow that nobody could begin did not fail: it is not built, and says whose failure is in the way', () => {
    const gone = { status: 'failed', unbuilt: true, checks: { passed: 0, run: 0 } }
    const nest = nestOf([flow('W-1', { status: 'failed', checks: { passed: 0, run: 2 } }), flow('W-2', { revises: 'W-1', status: 'failed', checks: { passed: 0, run: 0 } }), flow('W-3', { ...gone, reads: ['W-1'] }), flow('W-4', { ...gone, reads: ['W-3', 'W-4'] }), flow('W-5', gone)])
    expect(['W-3', 'W-4', 'W-5'].map((id) => nest.byId.get(id)!).map((n) => [n.state, n.says])).toEqual([['next', 'needs W2'], ['next', 'needs W2'], ['next', 'not built']])
    expect([nest.root.state, nest.root.done, nest.root.total]).toEqual(['bad', 0, 4])
  })

  it('what was cut from one workflow lies in one circle, a piece with its fixes too', () => {
    const nest = nestOf([flow('W-1'), flow('W-2'), flow('W-3'), flow('W-4', { status: 'registered' }), flow('W-5', { revises: 'W-1', checks: { passed: 1, run: 2 } })], [{ id: 'in:W-3', name: 'Message', workflow: 'W-3', holds: ['W-1', 'W-2', 'W-3'] }])
    expect(names(nest.root.kids)).toEqual(['in:W-3', 'W-4'])
    const g = nest.root.kids[0] as NestNode
    expect([g.name, g.tag, g.state, names(g.kids)]).toEqual(['Message', 'W3', 'bad', ['versions:W-5', 'W-2', 'W-3']])
  })

  it('a workflow that was cut twice is one circle, and a piece that was cut again is a circle in it', () => {
    const cut = (workflow: string, ...holds: string[]): MapGroup => ({ id: `in:${workflow}`, name: `Cut ${workflow}`, workflow, holds })
    const flows = [1, 2, 3, 4, 5, 6, 7].map((n) => flow(`W-${n}`))
    const nest = nestOf(flows, [cut('W-5', 'W-4', 'W-5'), cut('W-3', 'W-1', 'W-3'), cut('W-3', 'W-2', 'W-5', 'W-3')])
    expect(names(nest.root.kids)).toEqual(['in:W-3', 'W-6', 'W-7'])
    expect(names((nest.byId.get('in:W-3') as NestNode).kids)).toEqual(['W-1', 'W-2', 'W-3', 'in:W-5'])
    expect(names((nest.byId.get('in:W-5') as NestNode).kids)).toEqual(['W-4', 'W-5'])
    // two cuts that name each other: a broken record, and still every workflow is there once
    expect(names(flowsIn(nestOf(flows, [cut('W-1', 'W-1', 'W-2', 'W-3'), cut('W-2', 'W-2', 'W-1', 'W-4')]).root)).sort()).toEqual(flows.map((w) => w.id))
  })

  it('a level that is too full is put together by kind of work, and one that is not stays as it is', () => {
    const many = (n: number): MapWorkflow[] => Array.from({ length: n }, (_, i) => flow(`W-${i + 1}`, { stage: i < 3 ? 'technical_research' : i === 3 ? 'design' : 'build' }))
    expect(nestOf(many(CROWD)).root.kids).toHaveLength(CROWD)
    expect(nestOf(many(CROWD + 1)).root.kids.map((k) => [k.name, k.kids.length])).toEqual([['Technical research', 3], ['Name of W-4', 0], ['Build', 37]])
    expect(nestOf(many(60).map((w) => ({ ...w, stage: 'build' }))).root.kids).toHaveLength(60)
  })

  it('an upper circle tells only what crosses its edge', () => {
    const nest = nestOf(
      [flow('W-1', { files: [file('rules.md')] }), flow('W-2', { given: ['rules.md'], reads: ['W-1'], files: [file('a.py')] }), flow('W-3', { given: ['a.py'], reads: ['W-2', 'W-1'], files: [file('b.py')] }), flow('W-4', { reads: ['W-3'] })],
      [{ id: 'in:W-3', name: 'Both', workflow: 'W-3', holds: ['W-2', 'W-3'] }],
    )
    const t = through(nest, nest.byId.get('in:W-3') as NestNode)
    expect(t.from.map((f) => [f.path, f.by.id])).toEqual([['rules.md', 'W-1'], ['', 'W-1']]) // W-2 names the file, W-3 only the workflow
    expect(t.made.map((f) => f.path)).toEqual(['a.py', 'b.py'])
    expect(t.readers.map((x) => [x.node.id, x.files])).toEqual([['W-4', []]])
  })

  it('a run with nothing planned yet is one empty circle', () => {
    const { root } = nestOf([])
    expect([root.kids.length, root.total, root.done, root.state]).toEqual([0, 0, 0, 'off'])
  })
})
