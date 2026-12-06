import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProjectScreen } from '../screens/ProjectScreen'
import type { AuditRow } from '../api/project'
import { errorEnvelope, routeFetch, type Harness } from '../test/liveHarness'
import { DEPT, PID, projectPageRoutes, projectSnapshot } from '../test/fixtures/project/wire'

// jsdom has no WebGL: the step-flow scene is stood in (its own surface is proved in step-graph-surface.test.tsx)
vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))

const SETTINGS = `POST /api/settings?dept=${DEPT}`
const RESET = `POST /api/reset?dept=${DEPT}`
const ARTS = `GET /api/artifacts?dept=${DEPT}`
const FOLDER = `GET /api/teams/${DEPT}/folder`

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
  vi.unstubAllGlobals()
})
beforeEach(() => vi.unstubAllGlobals())

const ON = projectSnapshot({ decide_for_me: true })
const WORKING = { ...projectSnapshot(), caps: { plan: [{ ref: 'a1', dept: DEPT }, { ref: 'a2', dept: DEPT }] } }

async function mount(routes: Record<string, unknown> = {}, snapshot = projectSnapshot()): Promise<void> {
  h = routeFetch({ ...projectPageRoutes(snapshot), [ARTS]: { deliverables: [], records: [] }, ...routes } as Parameters<typeof routeFetch>[0])
  render(
    <MemoryRouter initialEntries={[`/project/${PID}`]}>
      <Routes>
        <Route path="/project/:id" element={<ProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { name: 'Launch notes site' })
}
const posts = () => h!.calls().filter((c) => c.method === 'POST')
async function openMenu(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
  return screen.findByRole('menu', { name: 'More actions' })
}

describe('the project header: the live line', () => {
  it('says which team works on which step', async () => {
    await mount({}, WORKING)
    expect(await screen.findByRole('button', { name: /Pulse is working on “Build the site”/ })).toBeInTheDocument()
  })

  it('is closed until clicked: "Decisions so far" lists only the moments that changed the project, newest first, with a letter and who', async () => {
    const audit: AuditRow[] = [
      { seq: 1, at: '2026-11-02T09:00:05', action: 'project.created', actor: 'owner', reason: '', decision: 'n/a' },
      { seq: 2, at: '2026-11-02T09:01:00', action: 'node.spawned', actor: 'conductor', node_id: 'nd_000000000002', reason: '', decision: 'n/a' },
      { seq: 3, at: '2026-11-02T09:02:00', action: 'gate.asked', actor: 'gatekeeper', reason: '', decision: 'n/a' },
      { seq: 4, at: '2026-11-02T09:03:00', action: 'tool.used', actor: 'node', reason: 'read, 2 times', decision: 'n/a' },
    ]
    await mount({ [`GET /api/projects/${PID}/audit?after=0&limit=500`]: audit }, WORKING)
    expect(screen.queryByRole('region', { name: 'Decisions so far' })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: /Pulse is working on/ }))
    const feed = await screen.findByRole('region', { name: 'Decisions so far' })
    expect(within(feed).getByText('Only the moments that change your project')).toBeInTheDocument()
    const rows = within(feed).getAllByRole('listitem')
    expect(rows.map((r) => r.textContent)).toEqual(['09:02SSutra · Asked you', '09:00YYou · The project was started'])
    fireEvent.keyDown(feed, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Decisions so far' })).toBeNull()
  })

  it('pages its moments 12 at a time', async () => {
    const audit: AuditRow[] = Array.from({ length: 30 }, (_, i) => ({ seq: i + 1, at: '2026-11-02T09:00:00', action: 'project.paused', actor: 'owner', reason: '', decision: 'n/a' }))
    await mount({ [`GET /api/projects/${PID}/audit?after=0&limit=500`]: audit }, WORKING)
    fireEvent.click(await screen.findByRole('button', { name: /Pulse is working on/ }))
    const feed = await screen.findByRole('region', { name: 'Decisions so far' })
    expect(within(feed).getAllByRole('listitem')).toHaveLength(12)
    fireEvent.click(within(feed).getByRole('button', { name: /next/i }))
    await waitFor(() => expect(within(feed).getByText(/13–24 of 30/)).toBeInTheDocument())
  })

  it('says so when nothing has changed the project yet', async () => {
    await mount({ [`GET /api/projects/${PID}/audit?after=0&limit=500`]: [] }, WORKING)
    fireEvent.click(await screen.findByRole('button', { name: /Pulse is working on/ }))
    expect(await screen.findByText('Nothing has changed the project yet.')).toBeInTheDocument()
  })
})

describe('the project header menu', () => {
  it('Decide for me is a real switch bound to the project: a click sends POST /api/settings?dept=pulse {"decide_for_me":true} with the token, and the answer shows', async () => {
    let token: string | null = null
    await mount({
      [SETTINGS]: (init: { headers?: HeadersInit }) => {
        token = new Headers(init.headers).get('X-Sutra-Token')
        return { ok: true, decide_for_me: true }
      },
    })
    const menu = await openMenu()
    const sw = within(menu).getByRole('menuitemcheckbox', { name: 'Decide for me' })
    expect(sw).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(sw)
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: `/api/settings?dept=${DEPT}`, body: { decide_for_me: true } }]))
    expect(token).toBeTruthy()
    await waitFor(() => expect(screen.getByText('Decide for me is on: Sutra answers the questions it may for you.')).toBeInTheDocument())
    expect(sw).toHaveAttribute('aria-checked', 'true')
  })

  it('the engine\'s answer wins over the click: it says the switch is still off, so it is off', async () => {
    await mount({ [SETTINGS]: { ok: true, decide_for_me: false } })
    const sw = within(await openMenu()).getByRole('menuitemcheckbox', { name: 'Decide for me' })
    fireEvent.click(sw)
    expect(await screen.findByText('Decide for me is off: questions come to you.')).toBeInTheDocument()
    expect(sw).toHaveAttribute('aria-checked', 'false')
  })

  it('starts on when the project has Decide for me on, and a refused change puts the switch back and says why', async () => {
    await mount({ [SETTINGS]: () => errorEnvelope(500, 'boom', 'boom') }, ON)
    const sw = within(await openMenu()).getByRole('menuitemcheckbox', { name: 'Decide for me' })
    expect(sw).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(sw)
    expect(await screen.findByText('The setting did not change. Try again.')).toBeInTheDocument()
    expect(sw).toHaveAttribute('aria-checked', 'true')
  })

  it('Start over names what it throws away; "no" sends nothing and "yes" sends POST /api/reset?dept=pulse', async () => {
    const confirm = vi.fn<(m?: string) => boolean>().mockReturnValueOnce(false).mockReturnValueOnce(true)
    vi.stubGlobal('confirm', confirm)
    // after a start over the page reads the project again: only the rows past the ones it has
    await mount({ [RESET]: { ok: true }, [`GET /api/projects/${PID}/audit?after=2&limit=500`]: [], [`GET /api/projects/${PID}/messages?after=1&limit=500`]: [] })
    let menu = await openMenu()
    expect(within(menu).getByRole('menuitem', { name: 'Start over' })).toHaveAccessibleDescription('Throws away the 1 finished part')
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Start over' }))
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(posts()).toEqual([])
    menu = await openMenu()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Start over' }))
    await waitFor(() => expect(posts()).toEqual([{ method: 'POST', url: `/api/reset?dept=${DEPT}` }]))
  })

  it('Download all files is one link to the team archive with the download attribute, once the team has made files', async () => {
    await mount({ [ARTS]: { deliverables: [{ name: 'site', label: 'The site', form: 'page', file: 'site/index.html', version: 1 }], records: [{}, {}] } })
    const menu = await openMenu()
    const link = await within(menu).findByRole('menuitem', { name: 'Download all files' })
    expect(link.tagName).toBe('A')
    expect(link).toHaveAttribute('href', `/api/teams/${DEPT}/archive`)
    expect(link).toHaveAttribute('download')
    expect(link).toHaveAccessibleDescription('')
    expect(link.textContent).toContain('One zip of 3 files')
  })

  it('Download all files is off, saying why, while the team has made nothing', async () => {
    await mount({ [ARTS]: { deliverables: [], records: [] } })
    const menu = await openMenu()
    const item = within(menu).getByRole('menuitem', { name: 'Download all files' })
    await waitFor(() => expect(h!.calls().some((c) => c.url === `/api/artifacts?dept=${DEPT}`)).toBe(true))
    expect(item).toBeDisabled()
    expect(item.textContent).toContain('Nothing made yet')
  })

  it('Copy folder path puts ~/... on the clipboard, never an absolute home path', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    await mount({ [FOLDER]: { path: '~/Documents/Pulse' } })
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Copy folder path' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('~/Documents/Pulse'))
    expect(await screen.findByText('Copied ~/Documents/Pulse')).toBeInTheDocument()
  })

  it('a team with no folder says so and copies nothing', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    await mount({ [FOLDER]: { path: '' } })
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Copy folder path' }))
    expect(await screen.findByText('This project has no folder yet.')).toBeInTheDocument()
    expect(writeText).not.toHaveBeenCalled()
  })
})
