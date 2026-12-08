import { afterEach, describe, expect, it } from 'vitest'
import { fetchAgentCounters, mapAgentCounters } from '../api/agentCounters'
import { counterFacts, functionCards } from '../screens/project/agentFacts'
import { bootServed, routeFetch, type Harness } from '../test/liveHarness'
import { COUNTS, FIVE, NO_COUNTS } from '../test/stripKit'

/* The read of what the function agents did, counted from the run's files (D578, `GET /api/agent-counters`). The fetcher is matched by its EXACT method + URL;
 * the mapper is pure and keeps only what the server sent: a count that is not a whole number of 0 or more is null, a missing group is all null, and nothing
 * is filled in. `counterFacts` turns the counts into the labelled rows a card and a panel draw, leaving out every null. Nothing reaches a server. */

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
  audit: { sentBack: 2 },
}
const NULLS = {
  identity: { charterItems: null, questions: null, conflictsDecided: null },
  adaptation: { workflowsPlanned: null, fixesProposed: null, assumptions: null },
  audit: { sentBack: null },
}

describe('the typed counts', () => {
  it('maps every field the server sends, and only those', () => {
    expect(mapAgentCounters(COUNTS)).toEqual(MAPPED)
  })

  it('a zero is a zero, and a field the server left out is null, never 0', () => {
    expect(mapAgentCounters({ identity: { charter_items: 0 }, adaptation: { workflows_planned: 3 } }).identity).toEqual({ charterItems: 0, questions: null, conflictsDecided: null })
    expect(mapAgentCounters({ identity: { charter_items: 0 }, adaptation: { workflows_planned: 3 } }).adaptation.workflowsPlanned).toBe(3)
    expect(mapAgentCounters({ identity: { charter_items: 0 }, adaptation: { workflows_planned: 3 } }).audit).toEqual({ sentBack: null })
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

describe('the facts of a function', () => {
  const m = mapAgentCounters(COUNTS)

  it('Identity: charter items, questions to you, conflicts decided', () => {
    expect(counterFacts('identity', m)).toEqual([['Charter items', '12'], ['Questions to you', '1'], ['Conflicts decided', '0']])
  })

  it('Adaptation: workflows planned, fixes proposed, assumptions', () => {
    expect(counterFacts('adaptation', m)).toEqual([['Workflows planned', '11'], ['Fixes proposed', '2'], ['Assumptions', '3']])
  })

  it('Audit: sent back. Priority, Coordination and a step have none', () => {
    expect(counterFacts('audit', m)).toEqual([['Sent back', '2']])
    for (const none of ['priority', 'coordination', 'W-3', '']) expect(counterFacts(none, m)).toEqual([])
  })

  it('leaves out a count that is null and every count when there are none to draw from', () => {
    expect(counterFacts('identity', mapAgentCounters({ identity: { charter_items: 0, questions: null, conflicts_decided: 5 } }))).toEqual([['Charter items', '0'], ['Conflicts decided', '5']])
    expect(counterFacts('identity', mapAgentCounters(NO_COUNTS))).toEqual([])
    expect(counterFacts('identity', null)).toEqual([])
  })

  it('a large count is written the way the rest of the app writes one', () => {
    expect(counterFacts('audit', mapAgentCounters({ audit: { sent_back: 1234 } }))).toEqual([['Sent back', '1.2k']])
  })

  it('the five cards carry them: facts for the three, none for Priority and Coordination, and the about sentence of every card', () => {
    const cards = functionCards(FIVE, null, null, m)
    expect(cards.map((c) => c.facts.length)).toEqual([3, 3, 0, 0, 1])
    expect(cards.every((c) => c.about.length > 20)).toBe(true)
    expect(functionCards(FIVE, null, null).every((c) => c.facts.length === 0)).toBe(true)
  })
})
