import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fixture from '../test/fixtures/teamState.web-design.json'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import {
  fetchArtifacts,
  fetchDepartment,
  fetchTeamState,
  fileHref,
  mapArtifacts,
  mapStateRead,
  mapTeamState,
} from '../api/teamRun'
import { COALESCE_MS, COMING_MS, HEARTBEAT_IDLE_MS, HEARTBEAT_RUNNING_MS, useRunMap, useTeamDept, useTeamRun } from '../hooks/useTeamRun'
import { stampOf } from '../screens/team/side/words'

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
  it('reads the state and the artifacts, always with the team', async () => {
    h = routeFetch({
      'GET /api/state?dept=web-design&since=0': fixture,
      'GET /api/state?dept=web-design&since=6&run=j2-1': SAVED,
      'GET /api/artifacts?dept=web-design': { deliverables: [], records: [] },
      'GET /api/artifacts?dept=web-design&run=j2-1': { deliverables: [], records: [] },
      'GET /api/departments/web-design': { id: 'web-design', name: 'sutra-pulse' },
    })
    await fetchTeamState('web-design', 0)
    await fetchTeamState('web-design', 6, 'j2-1')
    await fetchArtifacts('web-design')
    await fetchArtifacts('web-design', 'j2-1')
    await fetchDepartment('web-design')
    expect(urls()).toEqual([
      'GET /api/state?dept=web-design&since=0',
      'GET /api/state?dept=web-design&since=6&run=j2-1',
      'GET /api/artifacts?dept=web-design',
      'GET /api/artifacts?dept=web-design&run=j2-1',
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
    expect(state).toMatchObject({ status: 'running', step: 1, total: 6, partsTotal: 0, saved: '' })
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
    expect(b.result.current.read).toMatchObject({ status: 'error', error: { message: 'It broke' } })
  })
})

describe('a run that was told to go on', () => {
  const asks = (question: string): object => ({ ...fixture, status: 'waiting', outcome: 'Paused: a question', paused: { kind: 'fact', msg: '7', questions: [{ question, options: [] }] } })
  async function answered(): Promise<{ coming: () => boolean; now: (state: object) => Promise<void> }> {
    let state = asks('Which colours?')
    h = routeFetch({ 'GET /api/state?dept=web-design&since=0': () => state, 'GET /api/state?dept=web-design&since=6': () => ({ ...state, chat: [] }) })
    const { result } = renderHook(() => useTeamRun('web-design'))
    await flush()
    act(() => result.current.expect())
    await flush()
    return {
      coming: () => result.current.coming,
      now: async (next) => {
        state = next
        await flush(HEARTBEAT_RUNNING_MS)
      },
    }
  }

  it('the question that was just answered may stand in the record for a moment: that is no news', async () => {
    const run = await answered()
    expect(run.coming()).toBe(true)
    await run.now(asks('Which colours?'))
    expect(run.coming()).toBe(true)
    await run.now({ ...fixture, status: 'running', paused: null, outcome: '' })
    expect(run.coming()).toBe(false)
  })

  it('it stops waiting for the run when the same question stands there for 15 seconds, or another one comes', async () => {
    const run = await answered()
    for (let s = 0; s < 14; s += 2) await run.now(asks('Which colours?'))
    expect(run.coming()).toBe(true)
    await run.now(asks('Which colours?'))
    expect(run.coming()).toBe(false)
    h!.restore()
    const other = await answered()
    await other.now(asks('How many pages?'))
    expect(other.coming()).toBe(false)
  })

  it.each([[true, 6], [false, 0]])('the new run has written nothing yet: what was built stays when it goes on from there (%s), until the new record is there', async (keeps, rows) => {
    const STOPPED = { ...fixture, status: 'waiting', paused: null, outcome: 'Stopped: stopped on request' }, EMPTY = { status: 'idle', run_id: null, chat: [], total: 0 }
    let state: object = STOPPED
    h = routeFetch({ 'GET /api/state?dept=web-design&since=0': () => state, 'GET /api/state?dept=web-design&since=6': () => ({ ...state, chat: [] }) })
    const { result } = renderHook(() => useTeamRun('web-design'))
    const held = (): number => (result.current.read.status === 'ready' ? result.current.read.chat.length : -1)
    await flush()
    state = EMPTY
    act(() => result.current.expect(keeps))
    await flush()
    await flush(HEARTBEAT_RUNNING_MS)
    expect([held(), result.current.coming]).toEqual([rows, true])
    state = { ...fixture, status: 'running', paused: null }
    await flush(HEARTBEAT_RUNNING_MS)
    expect([held(), result.current.coming]).toEqual([6, false])
  })

  it('an empty record is believed when no new one came in time', async () => {
    let state: object = { ...fixture, status: 'waiting', paused: null, outcome: 'Stopped: stopped on request' }
    h = routeFetch({ 'GET /api/state?dept=web-design&since=0': () => state })
    const { result } = renderHook(() => useTeamRun('web-design'))
    await flush()
    state = { status: 'idle', run_id: null, chat: [], total: 0 }
    act(() => result.current.expect(true))
    for (let s = 0; s <= COMING_MS; s += HEARTBEAT_RUNNING_MS) await flush(HEARTBEAT_RUNNING_MS)
    expect(result.current.read.status === 'ready' && result.current.read.chat).toEqual([])
    expect(result.current.coming).toBe(false)
  })

  it('an answer that ended the run ends the waiting too', async () => {
    const run = await answered()
    await run.now({ ...fixture, status: 'waiting', paused: null, outcome: 'Done' })
    expect(run.coming()).toBe(false)
  })
})

describe('what is read again when the run moves', () => {
  it('a map that takes longer than the next change is used when it comes, and then asked for once more', async () => {
    const answer: Array<() => void> = []
    const map = (n: number): object => ({ schema: 'map/1', nodes: [], edges: [], groups: [], workflows: Array.from({ length: n }, (_, i) => ({ id: `W-${i + 1}`, name: 'x', status: 'done' })) })
    h = routeFetch({ 'GET /api/map?dept=web-design': () => new Promise<object>((done) => answer.push(() => done(map(answer.length)))) })
    const { result, rerender } = renderHook(({ key }) => useRunMap('web-design', undefined, key), { initialProps: { key: 'a' } })
    for (const key of ['b', 'c', 'd']) rerender({ key })
    expect(h.calls()).toHaveLength(1)
    await act(async () => answer[0]!())
    expect(result.current.map?.workflows).toHaveLength(1)
    expect(h.calls()).toHaveLength(2)
    await act(async () => answer[1]!())
    expect(result.current.map?.workflows).toHaveLength(2)
    expect(h.calls()).toHaveLength(2)
  })

  it('a builder who goes from reading to writing moves nothing; a call that ended does', () => {
    const state = (over: object): ReturnType<typeof mapTeamState> => mapTeamState({ ...fixture, live: { 'W-1': { call: 1, since: 1, step: 6, tool: 'Reading a.ts', tools: 1 } }, ...over })
    const at = stampOf(state({}))
    expect(stampOf(state({ live: { 'W-1': { call: 1, since: 1, step: 6, tool: 'Writing b.ts', tools: 2 } } }))).toBe(at)
    expect(stampOf(state({ live: {} }))).not.toBe(at)
    expect(stampOf(state({ total: 99 }))).not.toBe(at)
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
