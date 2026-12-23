import { afterEach, describe, expect, it } from 'vitest'
import { fetchActivity, fetchLibraryUses, fetchMade, fetchRunTemplates, fetchStory, madeGroup, mapActivity, mapLibraryUses, mapMade, mapRunTemplates, mapStory } from '../api/agentStory'
import { bootServed, routeFetch, type Harness } from '../test/liveHarness'

/* The reads the project page's agent cards, step stories, agent logs and file list draw from. Each fetcher is matched by its EXACT method + URL;
 * the mappers are pure and keep only what the server sent. Nothing reaches a server. */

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

describe('the run story: GET /api/state', () => {
  it('maps the chat rows, who works now, the status, the outcome and whether it waits on a question', () => {
    const s = mapStory({
      status: 'waiting',
      outcome: 'Done: ready',
      paused: { kind: 'question' },
      run_id: 'j2-1',
      chat: [
        { id: 4, who: 'identity', t: '09:00:05', text: 'Which mailbox?', pause: true },
        { id: 5, who: 'W-3', text: '' },
        { id: 6, who: 'audit', t: '09:01:00', text: 'Checked W-3' },
      ],
      live: { 'W-4': { tool: 'Write', call: 3 }, audit: {} },
    })
    expect(s.rows).toEqual([
      { id: '4', t: '09:00:05', who: 'identity', text: 'Which mailbox?', pause: true },
      { id: '6', t: '09:01:00', who: 'audit', text: 'Checked W-3', pause: false },
    ])
    expect(s.live).toEqual([
      { key: 'W-4', tool: 'Write' },
      { key: 'audit', tool: '' },
    ])
    expect([s.status, s.outcome, s.paused, s.run]).toEqual(['waiting', 'Done: ready', true, 'j2-1'])
  })

  it('a missing field is its empty value, never a sample', () => {
    expect(mapStory(null)).toEqual({ rows: [], live: [], status: '', outcome: '', paused: false, run: '', quietS: null })
  })

  it('asks the run by its exact URL, with and without a run', async () => {
    net({ 'GET /api/state?dept=web-design&since=0': { status: 'idle', chat: [] }, 'GET /api/state?dept=web-design&since=0&run=j2-9': { status: 'saved', chat: [] } })
    expect((await fetchStory('web-design')).status).toBe('idle')
    expect((await fetchStory('web-design', 'j2-9')).status).toBe('saved')
  })

  it('a team with no run (404) has an empty story, not an error; any other refusal throws', async () => {
    net({
      'GET /api/state?dept=a&since=0': () => new Response(JSON.stringify({ error: 'no such run' }), { status: 404, headers: { 'Content-Type': 'application/json' } }),
      'GET /api/state?dept=b&since=0': () => new Response(JSON.stringify({ error: 'boom' }), { status: 500, headers: { 'Content-Type': 'application/json' } }),
    })
    expect((await fetchStory('a')).rows).toEqual([])
    await expect(fetchStory('b')).rejects.toBeTruthy()
  })
})

describe('what one agent did: GET /api/activity', () => {
  const EVENTS = {
    events: [
      { kind: 'msg', t: '09:00:05', id: 1, msg: { id: 1, from: 'identity', sent: true, text: 'Wrote   the charter.\n12 must-haves', pause: false } },
      { kind: 'msg', t: '09:00:06', id: 2, msg: { id: 2, from: 'user', sent: false, text: 'Take the decisions for me.' } },
      { kind: 'msg', t: '09:01:00', id: 3, msg: { id: 3, from: 'identity', sent: true, text: 'How should I finish?', pause: true } },
      { kind: 'call', t: '09:01:01', id: 9, title: 'AI call 9', text: 'a reason' },
      { kind: 'plan', t: '09:02:00', title: 'Chose 2 stages: a, b', text: 'because', items: [] },
      { kind: 'judge', t: '09:03:00', title: 'Judge round 1: 5 at or above 0.80, 2 below', text: '', items: ['W-7: 0.62 weakest done_test'] },
      { kind: 'judge', t: '09:03:30', title: 'Judge round 2: 7 at or above 0.80, 0 below', text: 'all good', items: [] },
      { kind: 'judge', t: '09:04:00', title: 'Judged W-9: 0.55, below the gate', text: 'weakest inputs', items: [], workflow: 'W-9' },
      { kind: 'judge', t: '09:04:30', title: 'Judged W-10: not scored', text: '', items: [] },
      { kind: 'revise', t: '09:05:00', title: 'Revised W-7: the weakest check', text: 'narrow fix', items: [] },
    ],
  }

  it('rows come newest first, each with its mark, what, and why in the row’s own words; AI calls are not rows', () => {
    const rows = mapActivity(EVENTS)
    expect(rows.map((r) => [r.t, r.mark])).toEqual([
      ['09:05:00', 'retry'],
      ['09:04:30', 'dot'],
      ['09:04:00', 'cross'],
      ['09:03:30', 'check'],
      ['09:03:00', 'cross'],
      ['09:02:00', 'check'],
      ['09:01:00', 'question'],
      ['09:00:06', 'dot'],
      ['09:00:05', 'check'],
    ])
    expect(rows[0]).toMatchObject({ what: 'Revised W-7: the weakest check', why: 'narrow fix' })
    expect(rows[4].why).toBe('W-7: 0.62 weakest done_test') // no text: the first item says why
    expect(rows[7]).toMatchObject({ what: 'Take the decisions for me.', why: 'From user' })
    expect(rows[8].what).toBe('Wrote the charter. 12 must-haves') // one line
    expect(rows.some((r) => r.what.includes('AI call'))).toBe(false)
  })

  it('a run that recorded nothing for the agent has no rows', () => {
    expect(mapActivity({ schema: 'activity/1', who: 'audit', found: false, events: [] })).toEqual([])
    expect(mapActivity(undefined)).toEqual([])
  })

  it('asks for the agent in the run by its exact URL', async () => {
    net({ 'GET /api/activity?dept=web-design&run=j2-1&who=W-3': EVENTS })
    expect((await fetchActivity('web-design', 'j2-1', 'W-3')).length).toBe(9)
  })
})

describe('the library entries a run used: GET /api/run-templates', () => {
  it('maps the template, version, what was done with it, the section and the workflow; drops a decision with no template', () => {
    expect(
      mapLibraryUses({
        decisions: [
          { workflow: 'W-3', artifact: 'prd', section: 'Problem', action: 'reused', template: 'prd-problem', version: 2, kind_shown: 'reused' },
          { workflow: 'W-4', section: 'Users', action: 'created', template: 'prd-users' },
          { workflow: 'W-5', section: 'Nothing', action: 'generic' },
        ],
      }),
    ).toEqual([
      { workflow: 'W-3', template: 'prd-problem', version: '2', action: 'reused', section: 'Problem', reason: '', tooFewFacts: null, chosenBy: null, pickRejected: [], shapeFit: [] },
      { workflow: 'W-4', template: 'prd-users', version: '', action: 'created', section: 'Users', reason: '', tooFewFacts: null, chosenBy: null, pickRejected: [], shapeFit: [] },
    ])
  })

  it('D805: keeps why the router chose so, and a need with too few facts (D784); drops a malformed count', () => {
    const [u, v] = mapLibraryUses({
      decisions: [
        { workflow: 'W-6', template: 'Test Pulse', version: 1, action: 'reused', reason: 'no new fields or rules: nothing added', too_few_facts: { facts: 2, least: 3 } },
        { workflow: 'W-7', template: 'Test Pulse', version: 1, action: 'reused', too_few_facts: { facts: '2' } },
      ],
    })
    expect([u.reason, u.tooFewFacts]).toEqual(['no new fields or rules: nothing added', { facts: 2, least: 3 }])
    expect([v.reason, v.tooFewFacts]).toEqual(['', null])
  })

  it('D807: keeps who chose the template, the picks code refused and how its fields fit; a decision from before the choice has none', () => {
    const [u, v] = mapLibraryUses({
      decisions: [
        { workflow: 'W-12', template: 'Test Leaf menu', version: 1, action: 'reused', rule: 'p', chosen_by: 'adaptation',
          pick_rejected: [{ action: 'reuse', template: 'Other@1', why: 'Other@1 was made for Test Other, not Test Leaf' }, { why: '' }],
          shape_fit: [{ field: 'items', by: 'fact word', words: ['items'] }, { by: 'need field' },
            { field: 'categories', by: 'cited fact', fact: 'Show the test menu in four groups' }, { field: 'x', by: 'a guess' }] },
        { workflow: 'W-13', template: 'Test Leaf visit', version: 1, action: 'created', chosen_by: 'somebody' },
      ],
    })
    expect([u.chosenBy, u.pickRejected, u.shapeFit]).toEqual(['adaptation', ['Other@1 was made for Test Other, not Test Leaf'], [
      { field: 'items', by: 'fact word', words: ['items'], fact: '' },
      { field: 'categories', by: 'cited fact', words: [], fact: 'Show the test menu in four groups' },
      { field: 'x', by: 'fact word', words: [], fact: '' },
    ]])
    expect([v.chosenBy, v.pickRejected, v.shapeFit]).toEqual([null, [], []])
  })

  it('D805: says whether the library was on for the run; an older server that sends no flag is on only when the run has decisions', async () => {
    expect(mapRunTemplates({ decisions: [], library_on: false })).toEqual({ libraryOn: false, uses: [] })
    expect(mapRunTemplates({ decisions: [], library_on: true })).toEqual({ libraryOn: true, uses: [] })
    expect(mapRunTemplates({ decisions: [] }).libraryOn).toBe(false)
    expect(mapRunTemplates({ decisions: [{ workflow: 'W-1', template: 't', action: 'created' }] }).libraryOn).toBe(true)
    const h = net({ 'GET /api/run-templates?dept=web-design': { decisions: [], library_on: false }, 'GET /api/run-templates?dept=web-design&run=j2-1': { decisions: [], library_on: true } })
    expect((await fetchRunTemplates('web-design', undefined)).libraryOn).toBe(false)
    expect((await fetchRunTemplates('web-design', 'j2-1')).libraryOn).toBe(true)
    expect(h.calls().map((c) => c.url)).toEqual(['/api/run-templates?dept=web-design', '/api/run-templates?dept=web-design&run=j2-1'])
  })

  it('asks for the run by its exact URL', async () => {
    net({ 'GET /api/run-templates?dept=web-design&run=j2-1': { decisions: [] } })
    expect(await fetchLibraryUses('web-design', 'j2-1')).toEqual([])
  })
})

describe('what the team made: GET /api/artifacts', () => {
  it('groups by the output type’s form first, then the file’s own extension', () => {
    expect(madeGroup('document', 'prd.md')).toBe('documents')
    expect(madeGroup('doc', 'x.docx')).toBe('documents')
    expect(madeGroup('page', 'site/index.html')).toBe('code')
    expect(madeGroup('data', 'agent.py')).toBe('code')
    expect(madeGroup('data', 'digest.csv')).toBe('results')
    expect(madeGroup('image', 'shot.png')).toBe('results')
    expect(madeGroup('', 'notes.md')).toBe('documents')
  })

  it('maps the deliverables with their workflows and version; the records are not what the team made', () => {
    const made = mapMade({
      deliverables: [
        { name: 'Product requirements', label: 'PRD', file: 'prd.md', form: 'document', workflows: ['W-3'], version: 2 },
        { name: 'Agent', file: 'agent.py', form: 'data', workflows: ['W-6', 'W-7'], version: null },
        { file: '' },
      ],
      records: [{ name: 'Chat', file: 'chat.jsonl', form: 'data' }],
    })
    expect(made).toEqual([
      { name: 'Product requirements', file: 'prd.md', form: 'document', workflows: ['W-3'], version: '2', group: 'documents' },
      { name: 'Agent', file: 'agent.py', form: 'data', workflows: ['W-6', 'W-7'], version: '', group: 'code' },
    ])
  })

  it('asks for the team’s run, and a given run, by exact URLs', async () => {
    net({ 'GET /api/artifacts?dept=web-design': { deliverables: [] }, 'GET /api/artifacts?dept=web-design&run=j2-1': { deliverables: [] } })
    expect(await fetchMade('web-design')).toEqual([])
    expect(await fetchMade('web-design', 'j2-1')).toEqual([])
  })
})
