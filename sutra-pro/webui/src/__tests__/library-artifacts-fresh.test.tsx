import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { mapStatus, syncDue } from '../api/sharedLibrary'
import { recentTeams } from '../hooks/useRecentTeams'
import { DEPARTMENTS } from '../test/fixtures/library'
import { mountLibrary, teardownLibrary, where } from '../test/libraryKit'
import type { RouteTable } from '../test/liveHarness'

/** D883: Library > Artifacts opens on the team of the newest finished run, and syncs the shared library once when its last word is old or
 *  an error. The second team is the newest one here, so a page that opens on the first team fails. */

afterEach(teardownLibrary)

const TASKS = 'GET /api/tasks?limit=100'
const SYNC = 'POST /api/shared-library/sync?dept=web-design'
const task = (dept_id: string, status: string) => ({ id: `tsk_${dept_id}`, dept_id, status })
const catalog = { schema: 'library/1', artifacts: [] }
const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString()
const status = (over: Record<string, unknown> = {}) =>
  ({ connected: true, repo: 'example.test/shared', last_synced: ago(1), last_ok: ago(1), error: '', counts: {}, items: [], ...over })
const table = (tasks: unknown, shared: unknown = status()): RouteTable =>
  ({
  'GET /api/departments': DEPARTMENTS,
  'GET /api/needs-you': [],
  [TASKS]: tasks,
  'GET /api/catalog?dept=web': catalog,
  'GET /api/catalog?dept=web-design': catalog,
  'GET /api/shared-library?dept=web': shared,
  'GET /api/shared-library?dept=web-design': shared,
  [SYNC]: status({ counts: { taken: 3 } }),
}) as RouteTable
const asked = (net: { calls: () => { method: string; url: string }[] }, part: string): string[] =>
  net.calls().map((c) => `${c.method} ${c.url}`).filter((u) => u.includes(part))

describe('which team Artifacts opens on', () => {
  it('opens on the team of the newest finished run, and never asks for the first team on the way', async () => {
    const { net } = await mountLibrary('/library?tab=artifacts', table([task('web', 'stopped'), task('web-design', 'done'), task('web', 'done')]))
    expect(await screen.findByRole('combobox', { name: 'Pick a team' })).toHaveValue('web-design')
    await screen.findByText(/Nothing finished yet/)
    expect(asked(net, '/api/catalog')).toEqual(['GET /api/catalog?dept=web-design'])
    expect(where()).toBe('/library?tab=artifacts')
  })

  it('a team in the address wins, and the runs are not asked for', async () => {
    const { net } = await mountLibrary('/library?tab=artifacts&team=web', table([task('web-design', 'done')]))
    expect(await screen.findByRole('combobox', { name: 'Pick a team' })).toHaveValue('web')
    expect(asked(net, '/api/tasks')).toEqual([])
  })

  it('a team the person picks is kept', async () => {
    await mountLibrary('/library?tab=artifacts', table([task('web-design', 'done')]))
    fireEvent.change(await screen.findByRole('combobox', { name: 'Pick a team' }), { target: { value: 'web' } })
    await waitFor(() => expect(where()).toBe('/library?tab=artifacts&team=web'))
    expect(screen.getByRole('combobox', { name: 'Pick a team' })).toHaveValue('web')
  })

  it.each([
    ['no run has finished', [task('web-design', 'running')]],
    ['the newest run is of a team that is gone', [task('gone', 'done')]],
    ['the answer is not a list', { error: 'x' }],
  ])('opens on the first team when %s', async (_why, tasks) => {
    await mountLibrary('/library?tab=artifacts', table(tasks))
    expect(await screen.findByRole('combobox', { name: 'Pick a team' })).toHaveValue('web')
  })

  it('lists each team once, by its newest finished run', () => {
    const rows = [task('a', 'crashed'), task('b', 'done_with_open_items'), task('a', 'done'), task('b', 'done'), null, { dept_id: 3, status: 'done' }]
    expect(recentTeams(rows)).toEqual(['b', 'a'])
  })
})

describe('the shared library line syncs itself when its word is old', () => {
  const open = (shared: unknown) => mountLibrary('/library?tab=artifacts&team=web-design', table([], shared))

  it('an error left from an earlier sync is replaced by a new sync, asked once', async () => {
    const { net } = await open(status({ error: 'The folder is not in the repository yet.' }))
    expect(await screen.findByText(/3 taken/)).toBeInTheDocument()
    expect(screen.queryByText(/not in the repository yet/)).toBeNull()
    expect(asked(net, '/sync')).toEqual([SYNC])
  })

  it('a sync that fails again is not tried in a loop; the button still works', async () => {
    const failed = status({ error: 'Offline.' })
    const { net } = await mountLibrary('/library?tab=artifacts&team=web-design', { ...table([], failed), [SYNC]: failed } as RouteTable)
    await waitFor(() => expect(asked(net, '/sync')).toHaveLength(1))
    const button = await screen.findByRole('button', { name: 'Sync' })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(asked(net, '/sync')).toHaveLength(1)
    fireEvent.click(button)
    await waitFor(() => expect(asked(net, '/sync')).toHaveLength(2))
  })

  it.each([
    ['a fresh sync', status()],
    ['no shared library', { connected: false, repo: '', counts: {}, items: [] }],
  ])('%s asks for nothing', async (_what, shared) => {
    const { net } = await open(shared)
    await screen.findByText(/Nothing finished yet/)
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(asked(net, '/sync')).toEqual([])
  })

  it('is due after ten minutes, on an error, and when it never ran', () => {
    const now = Date.parse('2026-12-25T12:00:00')
    const at = (last_synced: string | null, error = '') => syncDue(mapStatus({ connected: true, last_synced, error }), now)
    expect([at('2026-12-25T11:51:00'), at('2026-12-25T11:49:00'), at(null), at('2026-12-25T11:59:00', 'Offline.')]).toEqual([false, true, true, true])
  })
})
