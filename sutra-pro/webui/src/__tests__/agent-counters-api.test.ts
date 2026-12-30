import { afterEach, describe, expect, it } from 'vitest'
import { fetchAgentCounters, mapAgentCounters } from '../api/agentCounters'
import { bootServed, routeFetch, type Harness } from '../test/liveHarness'
import { COUNTS, NO_COUNTS } from '../test/stripKit'

/* The read of what the function agents did, counted from the run's files (D578, `GET /api/agent-counters`). The fetcher is matched by its EXACT method + URL;
 * the mapper is pure and keeps only what the server sent: a count that is not a whole number of 0 or more is null, a missing group is all null, and nothing
 * is filled in. Nothing reaches a server. */

let h: Harness | null = null
let unboot: (() => void) | null = null
afterEach(() => {
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  unboot?.()
  h = null
  unboot = null
})
function net(table: Parameters<typeof routeFetch>[0]): Harness {
  unboot = bootServed()
  h = routeFetch(table)
  return h
}

const MAPPED = {
  identity: { charterItems: 12, questions: 1, conflictsDecided: 0 },
  adaptation: { workflowsPlanned: 11, fixesProposed: 2, assumptions: 3 },
  audit: { rounds: 3, sentBack: 2 },
}
const NULLS = {
  identity: { charterItems: null, questions: null, conflictsDecided: null },
  adaptation: { workflowsPlanned: null, fixesProposed: null, assumptions: null },
  audit: { rounds: null, sentBack: null },
}

describe('the typed counts', () => {
  it('maps every field the server sends, and only those', () => {
    expect(mapAgentCounters(COUNTS)).toEqual(MAPPED)
  })

  it('a zero is a zero, and a field the server left out is null, never 0', () => {
    expect(mapAgentCounters({ identity: { charter_items: 0 }, adaptation: { workflows_planned: 3 } }).identity).toEqual({ charterItems: 0, questions: null, conflictsDecided: null })
    expect(mapAgentCounters({ identity: { charter_items: 0 }, adaptation: { workflows_planned: 3 } }).adaptation.workflowsPlanned).toBe(3)
    expect(mapAgentCounters({ identity: { charter_items: 0 }, adaptation: { workflows_planned: 3 } }).audit).toEqual({ rounds: null, sentBack: null })
  })

  it('a body that is not an object, or has no group, is all null', () => {
    for (const bad of [null, undefined, 'x', 4, [], { identity: 'x', adaptation: [], audit: null }]) expect(mapAgentCounters(bad)).toEqual(NULLS)
  })

  it('a value that is not a whole number of 0 or more is not a count', () => {
    const bad = mapAgentCounters({ identity: { charter_items: -1, questions: 1.5, conflicts_decided: '3' }, adaptation: { workflows_planned: true, fixes_proposed: null, assumptions: 4 }, audit: { sent_back: {} } })
    expect(bad).toEqual({ ...NULLS, adaptation: { workflowsPlanned: null, fixesProposed: null, assumptions: 4 } })
  })
})

describe('GET /api/agent-counters', () => {
  it('asks for the team’s current run with nothing but the team, encoded', async () => {
    const net1 = net({ 'GET /api/agent-counters?dept=web-design': COUNTS })
    expect(await fetchAgentCounters('web-design')).toEqual(MAPPED)
    expect(net1.calls()).toEqual([{ method: 'GET', url: '/api/agent-counters?dept=web-design' }])
  })

  it('asks for a saved run with &run=, and encodes what it was given', async () => {
    const net1 = net({ 'GET /api/agent-counters?dept=web-design&run=j2-20261201-090000-0001': COUNTS, 'GET /api/agent-counters?dept=a%20b&run=r%2F1': NO_COUNTS })
    expect(await fetchAgentCounters('web-design', 'j2-20261201-090000-0001')).toEqual(MAPPED)
    expect(await fetchAgentCounters('a b', 'r/1')).toEqual(NULLS)
    expect(net1.calls().map((c) => c.url)).toEqual(['/api/agent-counters?dept=web-design&run=j2-20261201-090000-0001', '/api/agent-counters?dept=a%20b&run=r%2F1'])
  })

  it('a refusal throws, and an empty run string asks for the current run', async () => {
    const net1 = net({ 'GET /api/agent-counters?dept=web-design': () => new Response('{"error":"not_found"}', { status: 404 }) })
    await expect(fetchAgentCounters('web-design', '')).rejects.toBeTruthy()
    expect(net1.calls()).toEqual([{ method: 'GET', url: '/api/agent-counters?dept=web-design' }])
  })
})
