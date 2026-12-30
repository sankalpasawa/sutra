import { afterEach, describe, expect, it } from 'vitest'
import { fetchNode, mapAtom, mapNode, quietNodeView, statsText, usageText } from '../api/node'
import type { NodeDetailWire } from '../api/node'
import { lastWords, plainLine, plainWords, readLine } from '../screens/org/recordWords'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

/** One of the five of a team, as the server answers (NodeDetail with FnDetailMeta), without what the record does not read. */
const FN: NodeDetailWire = {
  node: {
    status: 'waiting',
    detail: 'Holding the brief.',
    dept_id: 'web',
    meta: {
      goal: 'Keep every decision true to the client’s intent.',
      context: ['charter', 'chat'],
      constraints: ['Never widen the scope'],
      wait_on: 'adaptation',
      hands_to: ['adaptation', 'audit'],
      stats: { calls: 12, seconds: 41, atoms_open: 1, atoms_closed: 5, atoms_failed: 1, atoms_total: 7 },
    },
  },
  atoms: [
    { id: 'r1:W-1.a1', schema: 'work-atom/0.3', state: 'open', goal: 'Write the charter', attempt: 2, ts_open: '2026-12-03T09:00:00Z', body: { constraints: ['Stay in the brief'] }, usage: { calls: 3, usd: 0.12 } },
    { id: 'r1:W-0.a1', schema: 'work-atom/0.3', state: 'closed', goal: 'Read the brief', attempt: 1, ts_open: '2026-12-03T08:40:00Z', body: {}, usage: {} },
  ],
  usage_total: { calls: 12, usd: 0.42, tokens_in: 7000, tokens_out: 2120 },
  task: { title: 'Build the landing page', status: 'running' },
}
/** Of one that did nothing yet. */
const BARE: NodeDetailWire = { node: { status: 'running', dept_id: 'web' } }

describe('mapNode', () => {
  it('reads one of the five faithfully: what it is for, what it goes by, whom it waits for, usage and stats', () => {
    const v = mapNode(FN)
    expect(v.goal).toBe('Keep every decision true to the client’s intent.')
    expect(v.context).toEqual(['charter', 'chat'])
    expect(v.constraints).toEqual(['Never widen the scope'])
    expect(v.handsTo).toEqual(['Planner', 'Reviewer'])
    // one that waits names who it waits on
    expect(v.statusWord).toBe('waits for Planner')
    expect(v.usage).toBe('12 calls · $0.42 · 7k in / 2k out tokens')
    expect(v.stats).toBe('12 calls, 41 s, 1 open, 5 done, 1 failed')
    expect(v.liveTask).toEqual({ title: 'Build the landing page', status: 'running' })
    expect(v.deptId).toBe('web')
  })

  it('orders atoms open-first then newest, and maps each one', () => {
    const v = mapNode(FN)
    expect(v.atoms.map((a) => a.state)).toEqual(['open', 'closed'])
    expect(v.atoms[0]).toMatchObject({ stateWord: 'at work on it', attempt: 2, constraints: ['Stay in the brief'], usage: '3 calls · $0.12' })
    expect(v.atomsTotal).toBe(7)
  })

  it('invents nothing for one that did nothing yet', () => {
    expect(mapNode(BARE)).toEqual({
      status: 'running',
      statusWord: 'at work',
      detail: '',
      goal: '',
      context: [],
      constraints: [],
      handsTo: [],
      usage: '',
      stats: '0 calls, 0 s, 0 open, 0 done',
      atoms: [],
      atomsTotal: 0,
      liveTask: null,
      deptId: 'web',
    })
  })

  it('one that the engine calls at work waits when nothing of its team is active', () => {
    const v = mapNode(BARE)
    expect(quietNodeView(v, { web: 3 })).toMatchObject({ status: 'waiting', statusWord: 'waiting' })
    expect(quietNodeView(v, { web: null })).toBe(v)
    expect(quietNodeView(v, {})).toBe(v)
  })
})

describe('usageText / statsText', () => {
  it('leaves out missing parts and never fabricates a figure', () => {
    expect(usageText({ calls: 1 })).toBe('1 call')
    expect(usageText({ usd: 0 })).toBe('$0.00')
    expect(usageText({ usd: 0.004 })).toBe('less than one cent')
    expect(usageText({ calls: 12, usd: 0.42, tokens_in: 7000, tokens_out: 2120 })).toBe('12 calls · $0.42 · 7k in / 2k out tokens')
    expect(usageText({})).toBe('')
    expect(usageText(null)).toBe('')
    expect(statsText({ calls: 0, atoms_open: 0, atoms_closed: 0 })).toBe('0 calls, 0 s, 0 open, 0 done')
  })
})

describe('one piece of work', () => {
  it('reads what a function atom produced and the module that did the work', () => {
    const atom = mapAtom({
      id: 'r1:W-1.a1',
      schema: 'work-atom/0.3',
      state: 'closed',
      goal: 'Write the charter',
      attempt: 1,
      ts_open: '2026-12-03T09:00:00Z',
      body: { produced: [{ name: 'A one-line charter', form: 'note' }], model: 'sonnet' },
    })
    expect(atom.made).toEqual(['A one-line charter (note)'])
    expect(atom.module).toBe('Claude (sonnet)')
  })
  it('a refused atom produced nothing; a code builder names "code, no AI call"', () => {
    const refused = mapAtom({ id: 'a', schema: 'work-atom/0.3', state: 'refused', goal: 'g', attempt: 0, ts_open: 't', body: { produced: [{ name: 'x' }], refusal: { message: 'nope' } } })
    expect(refused.made).toEqual([])
    expect(refused.reason).toBe('nope')
    const builder = mapAtom({ id: 'b', schema: 'atom/1', state: 'closed', goal: 'g', attempt: 1, ts_open: 't', body: { how: { kind: 'code' }, output: ['site/index.html'] } })
    expect(builder.module).toBe('code, no AI call')
    expect(builder.made).toEqual(['site/index.html'])
  })
})

describe('the words of a record', () => {
  it('every sentence that the engine writes for one of the five has words of the app', async () => {
    const node = (name: string): string => name // the types of node are not part of the web app
    const { readFileSync } = (await import(/* @vite-ignore */ node('node:fs'))) as { readFileSync: (path: string, as: string) => string }
    const { specs } = JSON.parse(readFileSync('../sutra_app/library/specs/function_specs.json', 'utf8')) as { specs: Record<string, { goal: string; reads: string[]; may_not: string[]; atom_templates: Array<{ goal: string }> }> }
    for (const [fn, spec] of Object.entries(specs)) {
      const all = [spec.goal, ...spec.reads, ...spec.may_not, ...spec.atom_templates.map((t) => t.goal.replace('{function}', fn).replace('{kind}', 'x'))]
      for (const line of all) {
        expect(plainLine(line), line).toMatch(/^[A-Z]/)
        expect(plainLine(line), line).not.toMatch(/J2|envelope|atom|Requester|owner|GRANT|Identity|Adaptation|hand-off/)
      }
    }
  })
  it('the last message has the names of the app, and shows where it was cut', () => {
    expect(lastWords('last seen: @Identity W-24.1 is done, @Requester')).toBe('To the Chief of Staff: W24.1 is done, you')
    const cut = lastWords(`last seen: ${'the files are at the folder root wi'.padStart(140, 'and so on ')}`)
    expect(cut).toMatch(/at the folder root…$/)
    expect(lastWords('last seen: All is well.')).toBe('All is well.')
    expect(lastWords('no message recorded')).toBe('')
  })
  it('what was read: the share of the budget, numbers of points, and nothing of the instructions of the engine', () => {
    const lines = ['charter: A shop: 12 done-when items, 1 to be confirmed', 'ledger: budget 8425/20338 used, 11913 left', 'workflows: 25 registered: W-24 failed, W-25 superseded', 'findings: audit of v2: 3/5 pass; D1 fails', 'chat: 1 messages', 'task: You are the priority function', 'proposal: ON THE TABLE: {"a": 1}']
    expect(lines.map(readLine)).toEqual(['The Charter, 12 points', 'The budget, 41% used', '25 workflows', 'The last check: 3 of 5 points met', '1 message', '', ''])
  })
  it('a sentence that speaks of the parts of the engine is left out', () => {
    expect(plainLine('J2.b: the atoms of W-3 follow the rules')).toBe('')
    expect(plainWords('J2.b: W-3 is ready')).toBe('W3 is ready')
  })
})

describe('the read', () => {
  let h: Harness
  afterEach(() => h.restore())
  it('asks for that one record; an id that is no id is never sent', async () => {
    h = routeFetch({ 'GET /api/graph/nodes/web.identity': FN })
    expect((await fetchNode('web.identity')).goal).toBe('Keep every decision true to the client’s intent.')
    await expect(fetchNode('../etc/passwd')).rejects.toMatchObject({ status: 404 })
    expect(h.calls()).toHaveLength(1)
  })
})
