/** The "…" of a run: what it offers in which state, where each item leads, and the exact write behind the ones that change something. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RunMenu } from '../screens/team/side/RunMenu'
import { sectionsStore } from '../hooks/useSections'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { TASK, TEAM, ask, file, flow, mountRun, said } from '../test/runKit'
import type { Given, Mounted } from '../test/runKit'

const SECTIONS = { version: 2, sections: [{ id: 'sec_hr0001', name: 'People', teams: [], collapsed: false, archived: false }], archived_teams: [] }
const FOLDER = 'GET /api/teams/web-design/folder'
const SAVED = 'j2-20261101-100000-aaaa'
const RESULT = { name: 'site', label: 'The site', form: 'page', file: 'site/index.html', version: 1 }
const FINISHED: Given = { state: { status: 'waiting', outcome: 'Done' }, chat: [said(1, 'user', 'Build a page')], made: { deliverables: [RESULT], records: 1 } as unknown as Given['made'] }

let h: Harness | null = null
afterEach(async () => {
  cleanup()
  await sectionsStore.settled()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
  vi.unstubAllGlobals()
})
const writes = () => h!.calls().filter((c) => c.method !== 'GET')

let renamed = 0
async function open(given: Given, routes: RouteTable = {}): Promise<{ page: Mounted; menu: HTMLElement }> {
  renamed = 0
  h = routeFetch({ 'GET /api/departments': [], 'GET /api/needs-you': [], 'GET /api/sections': SECTIONS, 'PUT /api/sections': ({ body }) => JSON.parse(String(body)) as object, ...routes })
  const page = mountRun(<RunMenu onRename={() => (renamed += 1)} />, given)
  return { page, menu: await openAgain() }
}
async function openAgain(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'More for sutra-pulse' }))
  return screen.findByRole('menu', { name: 'sutra-pulse options' })
}
const item = (menu: HTMLElement, name: string | RegExp): HTMLElement => within(menu).getByRole('menuitem', { name })
const names = (menu: HTMLElement): string[] => within(menu).getAllByRole('menuitem').map((x) => x.querySelector('.k-gr')!.firstChild!.textContent!)
const off = (menu: HTMLElement): string[] => within(menu).getAllByRole('menuitem').filter((x) => x.getAttribute('aria-disabled') === 'true').map((x) => x.querySelector('.k-gr')!.textContent!)

describe('what the menu offers', () => {
  it('a finished run: everything, and nothing is off', async () => {
    const { menu } = await open(FINISHED)
    await waitFor(() => expect(off(menu)).toEqual([]))
    expect(names(menu)).toEqual([
      'Rename', 'Move to a section', 'What the team knows', 'Earlier versions and runs', 'All activity', 'Run report',
      'Open the folder', 'Copy the folder’s path', 'Download all files', 'Save as a recipe', 'Start over', 'Archive', 'Delete…',
    ])
  })

  it('a run at work cannot be started over, archived or deleted, has no recipe yet, and says why', async () => {
    const { menu } = await open({ chat: FINISHED.chat })
    await waitFor(() => expect(off(menu)).not.toContain('Move to a sectionYour sections could not be read'))
    const busy = 'It is at work. Stop it first.'
    expect(off(menu)).toEqual(['Open the folderNothing is made yet', 'Download all filesNothing is made yet', 'Save as a recipeWhen the work is finished', `Start over${busy}`, `Archive${busy}`, `Delete…${busy}`])
    fireEvent.click(item(menu, /^Delete/))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(writes()).toEqual([])
  })

  it('a project where nothing ran yet has no history, no files and nothing to start over', async () => {
    const { menu } = await open({ state: { status: 'waiting' } })
    expect(names(menu)).toEqual(['Rename', 'Move to a section', 'What the team knows', 'Copy the folder’s path', 'Archive', 'Delete…'])
  })

  it('a project whose run was moved away by "Start over" still leads to it', async () => {
    const { menu, page } = await open({ state: { status: 'waiting' }, dept: { last_task_id: 'tsk_1' } as Given['dept'] })
    fireEvent.click(item(menu, 'Earlier versions and runs'))
    expect(page.went).toEqual([{ side: 'earlier', of: '' }])
  })

  it('a saved run is not started over; a project in the archive only shows what it holds', async () => {
    const { menu, page } = await open({ ...FINISHED, run: SAVED })
    expect(names(menu)).not.toContain('Start over')
    page.now({ run: undefined, archived: true })
    expect(names(menu)).toEqual(['What the team knows', 'Earlier versions and runs', 'All activity', 'Run report', 'Open the folder', 'Copy the folder’s path', 'Download all files', 'Save as a recipe'])
  })
})

describe('where the items lead', () => {
  it('Rename, the earlier versions and all activity open on the page itself', async () => {
    const { menu, page } = await open(FINISHED)
    fireEvent.click(item(menu, 'Rename'))
    expect(renamed).toBe(1)
    fireEvent.click(item(await openAgain(), 'Earlier versions and runs'))
    fireEvent.click(item(await openAgain(), 'All activity'))
    expect(page.went).toEqual([{ side: 'earlier', of: '' }, { side: 'activity', of: '' }])
  })

  it('What the team knows is a page of its own', async () => {
    const { menu, page } = await open(FINISHED)
    fireEvent.click(item(menu, /^What the team knows/))
    expect(page.path()).toBe(`/team/${TEAM}/knows`)
  })

  it('Run report opens on the task of this very run, and on the newest one when the server no longer knows it', async () => {
    const runs = 'GET /api/departments/web-design/runs'
    const { menu, page } = await open({ ...FINISHED, run: SAVED }, { [runs]: [{ run_id: 'j2-other', task_id: 'tsk_1' }, { run_id: SAVED, task_id: 'tsk_2' }] })
    fireEvent.click(item(menu, /^Run report/))
    await waitFor(() => expect(page.path()).toBe('/settings/diagnostics?run=tsk_2'))
    cleanup()
    h!.restore()
    const other = await open(FINISHED, { [runs]: () => errorEnvelope(500, 'boom', 'boom') })
    fireEvent.click(item(other.menu, /^Run report/))
    await waitFor(() => expect(other.page.path()).toMatch(/^\/settings\/diagnostics/))
  })
})

describe('the files', () => {
  it('Download all files is the archive of the run that is shown', async () => {
    const { menu, page } = await open(FINISHED)
    expect(item(menu, /^Download all files/)).toHaveAttribute('href', '/api/teams/web-design/archive')
    expect(item(menu, /^Download all files/)).toHaveAttribute('download')
    fireEvent.keyDown(menu, { key: 'Escape' })
    page.now({ run: SAVED })
    expect(item(await openAgain(), /^Download all files/)).toHaveAttribute('href', `/api/teams/web-design/archive?run=${SAVED}`)
  })

  it('Open the folder shows the first result there; while there is none, what a workflow wrote', async () => {
    const { menu, page } = await open(FINISHED, { 'POST /api/artifact/folder?dept=web-design': { ok: true } })
    fireEvent.click(item(menu, /^Open the folder/))
    await waitFor(() => expect(writes()).toHaveLength(1))
    page.now({ made: null, flows: [flow('W-1', { files: [file('specs/one.md')] })] })
    fireEvent.click(item(await openAgain(), /^Open the folder/))
    await waitFor(() => expect(writes()).toHaveLength(2))
    expect(writes().map((c) => (c.body as { name: string }).name)).toEqual(['site/index.html', 'specs/one.md'])
  })

  it('a folder that cannot be opened says so', async () => {
    const { menu } = await open(FINISHED, { 'POST /api/artifact/folder?dept=web-design': () => new Response(JSON.stringify({ ok: false, error: 'The folder is gone.' }), { status: 409 }) })
    fireEvent.click(item(menu, /^Open the folder/))
    expect(await screen.findByText('The folder is gone.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByText('The folder is gone.')).toBeNull()
  })

  it('Copy the folder’s path puts it, written ~/…, on the clipboard; a refused clipboard says the path in words', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error('no'))
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const { menu } = await open(FINISHED, { [FOLDER]: { path: '~/Documents/sutra-pulse' } })
    fireEvent.click(item(menu, 'Copy the folder’s path'))
    expect(await screen.findByText('Copied ~/Documents/sutra-pulse')).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith('~/Documents/sutra-pulse')
    fireEvent.click(item(await openAgain(), 'Copy the folder’s path'))
    expect(await screen.findByText('It could not be copied. The folder is ~/Documents/sutra-pulse')).toBeInTheDocument()
  })
})

describe('a recipe of a finished run', () => {
  const row = (project_id: string, id: string) => ({ id, project_id, project_title: 'A plan' })

  it('is made from the plan that ran in this project', async () => {
    const { menu, page } = await open(FINISHED, { 'GET /api/chart/standing': [row('prj_a', 'other'), row('prj_b', TEAM)], 'POST /api/projects/prj_b/save-as-recipe': { name: 'Pulse', steps: [] } })
    fireEvent.click(item(menu, 'Save as a recipe'))
    await waitFor(() => expect(page.path()).toBe('/recipes'))
    expect(writes()).toEqual([{ method: 'POST', url: '/api/projects/prj_b/save-as-recipe', body: {} }])
  })

  it('of work that was asked for in its own chat is made from its record; one that cannot be read says so', async () => {
    let gone = true
    const { menu, page } = await open(FINISHED, {
      'GET /api/chart/standing': [row('prj_a', 'other')],
      [`GET /api/map?dept=${TEAM}`]: () => (gone ? errorEnvelope(500, 'boom', 'boom') : { schema: 'map/1', nodes: [], edges: [], workflows: [{ id: 'W-1', name: 'The page', status: 'done' }] }),
      [`GET /api/state?dept=${TEAM}&since=0`]: { status: 'waiting', goal: { statement: 'A page.', done_when: [] }, chat: [] },
    })
    fireEvent.click(item(menu, 'Save as a recipe'))
    expect(await screen.findByText('The recipe could not be made. Try again.')).toBeInTheDocument()
    expect(page.path()).toBe(`/team/${TEAM}`)
    gone = false
    fireEvent.click(item(await openAgain(), 'Save as a recipe'))
    await waitFor(() => expect(page.path()).toBe('/recipes'))
    expect(writes()).toEqual([])
  })
})

describe('sections, the archive, and what is lost', () => {
  it('moves the project into a section and out of it again, the whole document in one write', async () => {
    const { menu } = await open(FINISHED)
    await waitFor(() => expect(item(menu, 'Move to a section')).not.toHaveAttribute('aria-disabled'))
    fireEvent.click(item(menu, 'Move to a section'))
    const second = await screen.findByRole('menu', { name: 'Move to a section' })
    expect(within(second).getByRole('menuitemradio', { name: 'No section' })).toBeChecked()
    fireEvent.click(within(second).getByRole('menuitemradio', { name: 'People' }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'PUT', url: '/api/sections', body: { sections: [{ id: 'sec_hr0001', teams: [TEAM] }] } })
  })

  it('the keyboard goes into the second menu, to the section it is in, and back; one that is off has none', async () => {
    const { menu } = await open(FINISHED)
    const move = item(menu, /^Move to a section/)
    move.focus()
    fireEvent.keyDown(move, { key: 'ArrowRight' })
    if (move.getAttribute('aria-disabled')) expect(screen.queryByRole('menu', { name: 'Move to a section' })).toBeNull()
    await waitFor(() => expect(move).not.toHaveAttribute('aria-disabled'))
    for (const go of [() => fireEvent.keyDown(move, { key: 'ArrowRight' }), () => fireEvent.click(move, { detail: 0 })]) {
      move.focus()
      go()
      const second = await screen.findByRole('menu', { name: 'Move to a section' })
      expect(within(second).getByRole('menuitemradio', { name: 'No section' })).toHaveFocus()
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
      expect(within(second).getByRole('menuitemradio', { name: 'People' })).toHaveFocus()
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
      expect(move).toHaveFocus()
      expect(screen.queryByRole('menu', { name: 'Move to a section' })).toBeNull()
    }
  })

  it('Archive puts it away, and the menu then offers to bring it back', async () => {
    const { menu } = await open(FINISHED)
    await waitFor(() => expect(off(menu)).toEqual([]))
    fireEvent.click(item(menu, /^Archive/))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toMatchObject({ method: 'PUT', url: '/api/sections', body: { archived_teams: [TEAM] } })
    fireEvent.click(item(await openAgain(), 'Bring back from the archive'))
    await waitFor(() => expect(writes()).toHaveLength(2))
    expect(writes()[1]).toMatchObject({ body: { archived_teams: [] } })
  })

  it('Start over and Delete ask first; Escape sends nothing and the focus goes back to the menu’s button', async () => {
    const { menu } = await open(FINISHED, { 'GET /api/chats/cs_27a6fc733411/messages?after=0&limit=200': { messages: [], next_after: 0 } })
    fireEvent.click(item(menu, 'Start over'))
    fireEvent.keyDown(await screen.findByRole('dialog', { name: 'Start over?' }), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(item(await openAgain(), 'Delete…'))
    const dialog = await screen.findByRole('dialog', { name: 'Delete sutra-pulse?' })
    expect(dialog).toHaveTextContent('Its files stay on this computer.')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'More for sutra-pulse' })).toHaveFocus()
    expect(writes()).toEqual([])
  })

  const WAITS: Given = { state: { status: 'waiting', outcome: 'Paused' }, chat: [said(1, 'user', 'Build a page')], asks: [ask()] }
  const waiting = { 'GET /api/departments/web-design': { id: TEAM, name: 'sutra-pulse', last_status: 'waiting_user', last_task_id: TASK, live_task_id: TASK }, [`POST /api/tasks/${TASK}/stop`]: { id: TASK } }

  it('a run that waits for your answer can be stopped from here, since its bar has no Stop', async () => {
    const { menu } = await open(WAITS, waiting)
    fireEvent.click(item(menu, 'Stop the work'))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Stop the work?' })).getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(writes()).toEqual([{ method: 'POST', url: `/api/tasks/${TASK}/stop`, body: {} }]))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('Delete ends a run that waits for your answer, and then hides the project', async () => {
    const { menu, page } = await open(WAITS, { ...waiting, 'DELETE /api/teams/web-design': { hidden: true } })
    fireEvent.click(item(menu, 'Delete…'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(page.path()).toBe('/'))
    expect(writes().map((c) => `${c.method} ${c.url}`)).toEqual([`POST /api/tasks/${TASK}/stop`, 'DELETE /api/teams/web-design'])
  })

  it('Delete hides the project and leaves its page', async () => {
    const { menu, page } = await open(FINISHED, { 'GET /api/departments/web-design': { id: TEAM, last_status: 'done', last_task_id: TASK }, 'DELETE /api/teams/web-design': { hidden: true } })
    fireEvent.click(item(menu, 'Delete…'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(page.path()).toBe('/'))
    expect(writes()).toEqual([{ method: 'DELETE', url: '/api/teams/web-design' }])
  })
})
