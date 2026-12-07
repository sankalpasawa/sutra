import { describe, expect, it } from 'vitest'
import type { AuditRow } from '../api/project'
import { decisionRows, MOMENTS } from '../screens/project/decisions'
import { projectSnapshot } from '../test/fixtures/project/wire'

const snap = projectSnapshot()
const row = (seq: number, action: string, over: Partial<AuditRow> = {}): AuditRow => ({ seq, at: '2026-11-02T09:00:00Z', action, actor: 'conductor', node_id: null, reason: '', decision: 'n/a', ...over })
const rows = (audit: AuditRow[]) => decisionRows(audit, snap.nodes, snap.project)

describe('decisionRows: only the moments that changed the project', () => {
  it('keeps the moments and drops how the project was made', () => {
    const audit = [
      row(1, 'project.created', { actor: 'owner' }),
      row(2, 'plan.accepted', { actor: 'gatekeeper' }),
      row(3, 'node.spawned'),
      row(4, 'tool.used', { actor: 'node', reason: 'read, 3 times' }),
      row(5, 'grant.issued', { actor: 'gatekeeper' }),
      row(6, 'node.heartbeat_lost'),
      row(7, 'gate.asked', { actor: 'gatekeeper' }),
      row(8, 'node.rework', { node_id: 'nd_000000000003', reason: 'the reviewer asked for changes' }),
    ]
    expect(rows(audit).map((r) => r.seq)).toEqual([8, 7, 2, 1])
  })

  it('newest first, each row with a clock time, an agent letter, a who and the words', () => {
    const [first] = rows([row(1, 'plan.accepted', { actor: 'gatekeeper', at: '2026-11-02T09:41:00' })])
    expect(first).toEqual({ seq: 1, time: '09:41', who: 'Sutra', letter: 'S', text: 'The plan was written' })
  })

  it('who: the owner is You, the reviewer is The reviewer (letter R), a step is its own name', () => {
    const out = rows([
      row(1, 'approval.denied', { actor: 'owner' }),
      row(2, 'verdict.received', { actor: 'node', node_id: 'nd_000000000003', reason: 'changes' }),
      row(3, 'scope.violation', { actor: 'node', node_id: 'nd_000000000003' }),
    ])
    expect(out.map((r) => [r.who, r.letter])).toEqual([['Build the site', 'B'], ['The reviewer', 'R'], ['You', 'Y']])
    expect(out[1].text).toBe('The reviewer gave its opinion: asks for changes')
  })

  it('an answer: the owner\'s own is You, Decide for me\'s is Sutra, with its reason', () => {
    const out = rows([
      row(1, 'gate.decided', { actor: 'gatekeeper', reason: 'decided_by owner' }),
      row(2, 'gate.decided', { actor: 'gatekeeper', reason: 'decided_by rule:decide_for_me: small_spend: under the ceiling' }),
    ])
    expect(out.map((r) => [r.who, r.text])).toEqual([
      ['Sutra', 'A question was answered: Sutra answered for you: under the ceiling'],
      ['You', 'A question was answered: you answered'],
    ])
  })

  it('every moment has words of its own, and none is a row of the plumbing', () => {
    for (const action of Object.keys(MOMENTS)) expect(rows([row(1, action)])).toHaveLength(1)
    for (const action of ['node.spawned', 'node.leased', 'node.done', 'tool.used', 'tool.logged', 'grant.issued', 'handoff.accepted', 'review.started']) {
      expect(rows([row(1, action)])).toEqual([])
    }
  })

  it('a missing audit or a row that is not a row is skipped, never thrown on', () => {
    expect(decisionRows(undefined, undefined, null)).toEqual([])
    expect(rows([null as unknown as AuditRow, row(1, 'project.paused', { actor: 'owner' })]).map((r) => r.text)).toEqual(['The project was paused'])
  })
})
