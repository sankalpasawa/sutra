import { describe, expect, it } from 'vitest'
import type { Story } from '../api/agentStory'
import type { AuditRow, ProjectSnapshot } from '../api/project'
import { agentFacts, functionCards, reworkNote, reworkOf } from '../screens/project/agentFacts'
import { FUNCTION_COPY, FUNCTION_ORDER } from '../screens/project/agentCopy'
import { fnRow } from '../test/stripKit'

/* What the five function cards say, worked out from rows only: the agent rows, the run's story and the project's audit rows. */

const story = (over: Partial<Story> = {}): Story => ({ rows: [], live: [], status: 'idle', outcome: '', paused: false, run: 'run_1', quietS: null, ...over })
const snap = (state = 'running', attempt = 2): ProjectSnapshot =>
  ({
    project: { id: 'p', title: 't', status: 'running', paused: false },
    nodes: [
      { id: 'n_w', project_id: 'p', role: 'worker', title: 'Build the digest', state, attempt },
      { id: 'n_r', project_id: 'p', role: 'reviewer', title: 'Check', state: 'planned' },
    ],
  }) as unknown as ProjectSnapshot
const back = (seq: number, node = 'n_w'): AuditRow => ({ seq, at: '2026-12-01T10:00:00Z', action: 'node.rework', node_id: node, reason: 'the reviewer asked for changes' })

describe('the five cards', () => {
  it('are always the same five, in order, with the product’s own role words, whatever the rows say', () => {
    const cards = functionCards([], null, null)
    expect(cards.map((c) => c.key)).toEqual([...FUNCTION_ORDER])
    expect(cards.map((c) => c.role)).toEqual(FUNCTION_ORDER.map((k) => FUNCTION_COPY[k].role))
    expect(cards.every((c) => c.state === 'waiting' && c.line === '' && c.agent === null)).toBe(true)
  })

  it('an agent whose row is live is Working; so is one the run names in `live`, with the tool it uses', () => {
    const cards = functionCards([fnRow('priority', { live: true }), fnRow('coordination')], story({ live: [{ key: 'coordination', tool: 'Write' }] }), null)
    const by = (k: string) => cards.find((c) => c.key === k)!
    expect([by('priority').state, by('priority').word]).toEqual(['working', 'Working'])
    expect([by('coordination').state, by('coordination').line]).toEqual(['working', 'Using Write'])
  })

  it('what an agent said last is its line; the question it holds on a paused run makes it Needs you', () => {
    const rows = [
      { id: '1', t: '09:00:01', who: 'identity', text: 'Wrote the charter.', pause: false },
      { id: '2', t: '09:00:02', who: 'adaptation', text: 'Planned   11 workflows.', pause: false },
      { id: '3', t: '09:00:03', who: 'identity', text: 'How should I finish?', pause: true },
    ]
    const cards = functionCards([fnRow('identity')], story({ rows, paused: true, status: 'waiting' }), null)
    expect(cards[0]).toMatchObject({ key: 'identity', state: 'needs', word: 'Needs you', line: 'How should I finish?' })
    expect(cards[1].line).toBe('Planned 11 workflows.')
    // the same question on a run that is not paused is only a line
    expect(functionCards([], story({ rows }), null)[0].state).toBe('waiting')
  })

  it('a run that ended Done makes every agent Done, but not while it still runs', () => {
    expect(functionCards([], story({ outcome: 'Done: all ready' }), null).map((c) => c.state)).toEqual(['done', 'done', 'done', 'done', 'done'])
    expect(functionCards([], story({ status: 'running', outcome: 'Done: all ready' }), null)[0].state).toBe('waiting')
    // any other ending is not Done
    expect(functionCards([], story({ outcome: 'Stopped: you stopped it' }), null).map((c) => c.state)).toEqual(['waiting', 'waiting', 'waiting', 'waiting', 'waiting'])
  })

  it('only Audit is Sent back, and only while the step it sent back has not been handed in again', () => {
    const open = reworkOf(snap('running'), [back(1)])
    expect(functionCards([], null, open).map((c) => c.state)).toEqual(['waiting', 'waiting', 'waiting', 'waiting', 'back'])
    const closed = reworkOf(snap('done'), [back(1)])
    expect(functionCards([], null, closed)[4].state).toBe('waiting')
  })
})

describe('Audit sending a step back', () => {
  it('is read only from `node.rework` audit rows: other rows say nothing', () => {
    expect(reworkOf(snap(), [])).toBeNull()
    expect(reworkOf(snap(), [{ seq: 1, at: 'x', action: 'node.retry', node_id: 'n_w' }])).toBeNull()
    expect(reworkOf(snap(), [back(1, 'n_gone')])).toBeNull()
  })

  it('names the newest send-back, counts the times for that step, and says where the step stands', () => {
    const r = reworkOf(snap('running', 3), [back(1), back(7), back(4)])!
    expect(r).toMatchObject({ node: 'n_w', name: 'Build the digest', times: 3, state: 'running', attempt: 3 })
    expect(reworkNote(r)).toBe('Audit sent Build the digest back (3 times). It is being redone (try 3).')
    expect(reworkNote(reworkOf(snap('planned', 2), [back(1)])!)).toBe('Audit sent Build the digest back. It waits to be redone (try 2).')
    expect(reworkNote(reworkOf(snap('done', 1), [back(1)])!)).toBe('Audit sent Build the digest back. It was redone and handed in again.')
  })
})

describe('the facts of an agent row', () => {
  it('are calls, spend and the last time, each only when the row has it', () => {
    expect(agentFacts(fnRow('audit', { usage: { calls: 4, usd: 0.5, tokens_in: 1, tokens_out: 1, by_purpose: {} }, last_at: null }))).toEqual([
      ['Calls', '4'],
      ['Spend', '$0.50'],
    ])
    const none = fnRow('audit', { usage: { calls: undefined as unknown as number, usd: null as unknown as number, tokens_in: 0, tokens_out: 0, by_purpose: {} }, last_at: null })
    expect(agentFacts(none)).toEqual([])
  })
})
