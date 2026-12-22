import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import {
  fetchArtifacts,
  fetchDeliverableRecord,
  fetchDepartment,
  fetchPartRecord,
  fetchTeamState,
  fileHref,
  mapArtifacts,
  mapPartRecord,
  mapStateRead,
} from '../api/teamRun'
import { COALESCE_MS, HEARTBEAT_IDLE_MS, HEARTBEAT_RUNNING_MS, useTeamDept, useTeamRun } from '../hooks/useTeamRun'

let h: Harness | null = null
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  h?.restore()
  h = null
  vi.useRealTimers()
})

const flush = async (ms = 0): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
const urls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)
const SAVED = { ...fixture, status: 'saved', saved: 'j2-1', run_id: 'j2-1' }

describe('the wire: exact URLs', () => {
  it('reads the state, the artifacts and one record, always with the team', async () => {
    h = routeFetch({
      'GET /api/state?dept=web-design&since=0': fixture,
      'GET /api/state?dept=web-design&since=6&run=j2-1': SAVED,
      'GET /api/artifacts?dept=web-design': { deliverables: [], records: [] },
      'GET /api/artifacts?dept=web-design&run=j2-1': { deliverables: [], records: [] },
      'GET /api/record?dept=web-design&sec=hero%20copy': {},
      'GET /api/record?dept=web-design&art=site%2Findex.html&run=j2-1': {},
      'GET /api/departments/web-design': { id: 'web-design', name: 'sutra-pulse' },
    })
    await fetchTeamState('web-design', 0)
    await fetchTeamState('web-design', 6, 'j2-1')
    await fetchArtifacts('web-design')
    await fetchArtifacts('web-design', 'j2-1')
    await fetchPartRecord('web-design', 'hero copy')
    await fetchDeliverableRecord('web-design', 'site/index.html', 'j2-1')
    await fetchDepartment('web-design')
    expect(urls()).toEqual([
      'GET /api/state?dept=web-design&since=0',
      'GET /api/state?dept=web-design&since=6&run=j2-1',
      'GET /api/artifacts?dept=web-design',
      'GET /api/artifacts?dept=web-design&run=j2-1',
      'GET /api/record?dept=web-design&sec=hero%20copy',
      'GET /api/record?dept=web-design&art=site%2Findex.html&run=j2-1',
      'GET /api/departments/web-design',
    ])
  })

  it('a document download is /file/<md>?dept=, with the run when there is one', () => {
    expect(fileHref('web-design', 'prd.md')).toBe('/file/prd.md?dept=web-design')
    expect(fileHref('web-design', 'docs/prd one.md', 'j2-1')).toBe('/file/docs/prd%20one.md?dept=web-design&run=j2-1')
  })

  it('maps the captured payload without inventing anything', () => {
    const { state, rows } = mapStateRead(fixture)
    expect(rows).toHaveLength(6)
    expect(rows[1]).toMatchObject({ who: 'user', text: 'Take the decisions for me.' })
    expect(state).toMatchObject({ status: 'running', step: 1, total: 6, partsTotal: 0, siteName: '', saved: '' })
    expect(mapArtifacts({ deliverables: [{ name: 'a', file: 'x/a.html', form: 'page' }, { nope: 1 }], records: [1, 2] })).toEqual({
      deliverables: [{ name: 'a', label: 'a', form: 'page', file: 'x/a.html', version: null }],
      records: 2,
    })
  })
})

describe('useTeamRun: the cadence', () => {
  it('asks since=0 first, then since = the rows it holds', async () => {
    h = routeFetch({
      'GET /api/state?dept=web-design&since=0': fixture,
      'GET /api/state?dept=web-design&since=6': { ...fixture, chat: [] },
    })
    const { result } = renderHook(() => useTeamRun('web-design'))
    await flush()
    expect(urls()).toEqual(['GET /api/state?dept=web-design&since=0'])
    expect(result.current.read.status === 'ready' && result.current.read.chat).toHaveLength(6)
    await flush(HEARTBEAT_RUNNING_MS)
    expect(urls()).toEqual(['GET /api/state?dept=web-design&since=0', 'GET /api/state?dept=web-design&since=6'])
    // the second answer carried no new rows: the copy still holds the six
    expect(result.current.read.status === 'ready' && result.current.read.chat).toHaveLength(6)
  })

  it('adds the new rows to its copy', async () => {
    const more = { id: 7, who: 'identity', t: '09:01:00', to_user: true, text: 'Planning now.' }
    h = routeFetch({
      'GET /api/state?dept=web-design&since=0': fixture,
      'GET /api/state?dept=web-design&since=6': { ...fixture, chat: [more], total: 7 },
      'GET /api/state?dept=web-design&since=7': { ...fixture, chat: [], total: 7 },
    })
    const { result } = renderHook(() => useTeamRun('web-design'))
    await flush()
    await flush(HEARTBEAT_RUNNING_MS)
    expect(result.current.read.status === 'ready' && result.current.read.chat.map((c) => c.id)).toEqual(['1', '2', '3', '4', '5', '6', '7'])
    await flush(HEARTBEAT_RUNNING_MS)
    expect(urls().at(-1)).toBe('GET /api/state?dept=web-design&since=7')
  })

  it('reads the whole run again when its copy no longer adds up (the run started over)', async () => {
    h = routeFetch({
      'GET /api/state?dept=web-design&since=0': fixture,
      'GET /api/state?dept=web-design&since=6': { ...fixture, chat: [], total: 2 },
    })
    renderHook(() => useTeamRun('web-design'))
    await flush()
    await flush(HEARTBEAT_RUNNING_MS)
    expect(urls()).toEqual([
      'GET /api/state?dept=web-design&since=0',
      'GET /api/state?dept=web-design&since=6',
      'GET /api/state?dept=web-design&since=0',
    ])
  })

  it('a saved run adds &run= and has no heartbeat', async () => {
    h = routeFetch({ 'GET /api/state?dept=web-design&since=0&run=j2-1': SAVED })
    renderHook(() => useTeamRun('web-design', 'j2-1'))
    await flush()
    await flush(HEARTBEAT_IDLE_MS * 3)
    expect(urls()).toEqual(['GET /api/state?dept=web-design&since=0&run=j2-1'])
  })

  it('beats every 2 s while running and every 15 s when it is not (the numbers themselves, in milliseconds)', async () => {
    expect(HEARTBEAT_RUNNING_MS).toBe(2000)
    expect(HEARTBEAT_IDLE_MS).toBe(15000)
    h = routeFetch({
      'GET /api/state?dept=web-design&since=0': { ...fixture, status: 'waiting' },
      'GET /api/state?dept=web-design&since=6': { ...fixture, status: 'waiting', chat: [] },
    })
    renderHook(() => useTeamRun('web-design'))
    await flush()
    await flush(HEARTBEAT_RUNNING_MS)
    expect(urls()).toHaveLength(1) // not yet: waiting waits 15 s
    await flush(15000 - 2000 - 1)
    expect(urls()).toHaveLength(1) // 14,999 ms after the first read: still quiet
    await flush(1)
    expect(urls()).toHaveLength(2) // at 15,000 ms exactly
    await flush(14999)
    expect(urls()).toHaveLength(2)
    await flush(1)
    expect(urls()).toHaveLength(3)
  })

  it('a running run beats at 2,000 ms exactly, not a moment before', async () => {
    h = routeFetch({
      'GET /api/state?dept=web-design&since=0': fixture,
      'GET /api/state?dept=web-design&since=6': { ...fixture, chat: [] },
    })
    renderHook(() => useTeamRun('web-design'))
    await flush()
    expect(urls()).toHaveLength(1)
    await flush(1999)
    expect(urls()).toHaveLength(1)
    await flush(1)
    expect(urls()).toHaveLength(2)
    await flush(1999)
    expect(urls()).toHaveLength(2)
    await flush(1)
    expect(urls()).toHaveLength(3)
  })

  it('reads again, once, a moment after a stream frame', async () => {
    h = routeFetch({
      'GET /api/state?dept=web-design&since=0': { ...fixture, status: 'waiting' },
      'GET /api/state?dept=web-design&since=6': { ...fixture, status: 'waiting', chat: [] },
    })
    renderHook(() => useTeamRun('web-design'))
    await flush()
    expect(h.streams()).toEqual(['/api/events'])
    act(() => {
      h!.emit('task.updated', {})
      h!.emit('chat.message', {})
      h!.emit('atom.updated', {})
    })
    await flush(COALESCE_MS - 1)
    expect(urls()).toHaveLength(1)
    await flush(1)
    expect(urls()).toHaveLength(2)
  })

  it('a team with no run (404 "no such run") is "empty", and a failure on the first read is an error', async () => {
    h = routeFetch({ 'GET /api/state?dept=web-design&since=0': () => errorEnvelope(404, 'not_found', 'no such run') })
    const a = renderHook(() => useTeamRun('web-design'))
    await flush()
    expect(a.result.current.read.status).toBe('empty')
    h.restore()
    h = routeFetch({ 'GET /api/state?dept=web-design&since=0': () => errorEnvelope(500, 'boom', 'It broke') })
    const b = renderHook(() => useTeamRun('web-design'))
    await flush()
    expect(b.result.current.read).toEqual({ status: 'error', message: 'It broke' })
  })
})

describe('useTeamDept: is there such a team?', () => {
  it('reads GET /api/departments/<id>', async () => {
    h = routeFetch({ 'GET /api/departments/web-design': { id: 'web-design', name: 'sutra-pulse' } })
    const { result } = renderHook(() => useTeamDept('web-design'))
    await flush()
    expect(result.current.read).toEqual({ status: 'ready', dept: { id: 'web-design', name: 'sutra-pulse' } })
    expect(urls()).toEqual(['GET /api/departments/web-design'])
  })

  it('a 404 is missing; an id that cannot be a team is missing without asking', async () => {
    h = routeFetch({ 'GET /api/departments/ghost': () => errorEnvelope(404, 'not_found', 'No such team') })
    const a = renderHook(() => useTeamDept('ghost'))
    await flush()
    expect(a.result.current.read.status).toBe('missing')
    const b = renderHook(() => useTeamDept('prj_0123456789ab'))
    await flush()
    expect(b.result.current.read.status).toBe('missing')
    expect(urls()).toEqual(['GET /api/departments/ghost'])
  })
})

describe('what a part runs on (D558)', () => {
  it('maps how each workflow of a part runs, and an older record to none', () => {
    const rec = mapPartRecord({
      goal: 'g',
      how: [
        { workflow: 'W-1', model: 'haiku', effort: 'low', template: 'none', skills: [], reason: 'settings are given' },
        'junk',
        { workflow: 'W-2' },
        { workflow: 'W-3', model: 'opus', effort: 'high', template: 'none', skills: ['a', 7], reason: 'r' },
      ],
    })
    expect(rec.how).toEqual([
      { workflow: 'W-1', model: 'haiku', effort: 'low', template: 'none', skills: [], reason: 'settings are given', library: null, workflowTemplate: null },
      { workflow: 'W-3', model: 'opus', effort: 'high', template: 'none', skills: ['a'], reason: 'r', library: null, workflowTemplate: null },
    ])
    expect(mapPartRecord({ goal: 'g' }).how).toEqual([])
    expect(mapPartRecord({ goal: 'g', how: 'x' }).how).toEqual([])
  })

  it('D803: a workflow carries its library decision and its own (D628) template, each mapped whole or not at all', () => {
    const [h] = mapPartRecord({
      goal: 'g',
      how: [
        {
          workflow: 'W-6',
          model: 'sonnet',
          effort: 'medium',
          template: 'W-6 template v1',
          skills: [],
          reason: 'r',
          library: { template: 'Test Pulse', version: 2, kind: 'specialised', action: 'extended', reason: 'adds field sender_count', too_few_facts: { facts: 2, least: 3 } },
          workflow_template: { label: 'W-6 template v1', workflow: 'W-6', version: 1, files: [{ path: 'digest.py', format: 'python', fields: ['main', 3], checks: ['It defines main.'] }, { format: 'x' }] },
        },
      ],
    }).how
    expect(h.library).toEqual({ template: 'Test Pulse', version: 2, kind: 'specialised', action: 'extended', reason: 'adds field sender_count', tooFewFacts: { facts: 2, least: 3 } })
    expect(h.workflowTemplate).toEqual({ label: 'W-6 template v1', version: 1, files: [{ path: 'digest.py', format: 'python', fields: ['main'], checks: ['It defines main.'] }] })
    const [bare] = mapPartRecord({ how: [{ workflow: 'W-1', model: 'm', library: { version: 2 }, workflow_template: { files: [] } }] }).how
    expect([bare.library, bare.workflowTemplate]).toEqual([null, null])
  })
})
