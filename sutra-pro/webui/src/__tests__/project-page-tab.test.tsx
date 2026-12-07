import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectSnapshot } from '../api/project'
import { projectRoute } from '../lib/routes'
import { resolveProjectTab, ProjectScreen } from '../screens/ProjectScreen'
import { PAGES_REFRESH_MS } from '../screens/project/usePlanPages'
import { routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { PID, projectPageRoutes, projectSnapshot } from '../test/fixtures/project/wire'
import { QUIET_STATE } from '../test/stripKit'

/** The project (multi-team plan) page's Page tab: the team page's own Page tab, for a team of the plan that made a page. It is there only when one did;
 *  with several, a small segmented choice says whose; the address holds `?tab=page` and `?team=`. Every URL is matched whole; nothing starts a run. */

// jsdom has no WebGL: the step-flow scene is stood in (its own surface is proved in step-graph-surface.test.tsx)
vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))

let net: Harness | undefined
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  const missed = net?.unmatched() ?? []
  net?.restore()
  net = undefined
  vi.restoreAllMocks()
  expect(missed).toEqual([])
})

const PULSE = 'pulse'
const BEAN = 'bean-there'
const SITE = { name: 'Launch site', label: 'Launch site', form: 'page', file: 'site/index.html', version: 1 }
const NOTES = { name: 'Notes', label: 'Notes', form: 'document', file: 'notes.md', version: 1 }
const PAGE = (dept: string, rows: object[] = [SITE]): RouteTable => ({ [`GET /api/artifacts?dept=${dept}`]: { deliverables: rows, records: [] } })
const SOURCE = (dept: string): RouteTable => ({
  [`GET /api/artifact?name=site%2Findex.html&dept=${dept}`]: () => new Response('<!doctype html><title>x</title><header><h1>Launch</h1></header><footer>bye</footer>', { status: 200, headers: { 'Content-Type': 'text/plain' } }),
})

/** A plan whose steps run in the teams named, in that order (a team once per step that names it). */
function snapshotOf(depts: string[], status: ProjectSnapshot['project']['status'] = 'running'): ProjectSnapshot {
  const snap = projectSnapshot({ status })
  return { ...snap, caps: { plan: depts.map((dept, i) => ({ ref: `a${i + 1}`, dept })) } }
}

function Where(): null {
  const l = useLocation()
  ;(globalThis as { __where?: string }).__where = l.pathname + l.search
  return null
}
const where = (): string => (globalThis as { __where?: string }).__where ?? ''
const urls = (): string[] => net!.calls().map((c) => `${c.method} ${c.url}`)

function boot(path: string, extra: RouteTable = {}, depts = [PULSE]): void {
  net = routeFetch({
    ...projectPageRoutes(snapshotOf(depts)),
    'GET /api/departments': [
      { id: PULSE, name: 'Pulse', purpose: '', node_status: 'idle', live_task_id: null, last_status: null, session_id: null, functions: [] },
      { id: BEAN, name: 'Bean There', purpose: '', node_status: 'idle', live_task_id: null, last_status: null, session_id: null, functions: [] },
    ],
    ...extra,
  })
  render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/project/:id" element={<ProjectScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}
const tabs = (): string[] => screen.getAllByRole('tab').map((t) => t.textContent ?? '')
const frames = (): string[] => Array.from(document.querySelectorAll('iframe')).map((f) => f.getAttribute('src') ?? '')

describe('the address of the tab', () => {
  it('projectRoute: the plan alone, on a tab, and on the Page tab of a team; keys alphabetical, values encoded', () => {
    expect(projectRoute(PID)).toBe(`/project/${PID}`)
    expect(projectRoute(PID, { tab: 'page' })).toBe(`/project/${PID}?tab=page`)
    expect(projectRoute(PID, { tab: 'work' })).toBe(`/project/${PID}?tab=work`)
    expect(projectRoute(PID, { tab: 'how' })).toBe(`/project/${PID}?tab=how`)
    expect(projectRoute(PID, { tab: 'page', team: 'bean-there' })).toBe(`/project/${PID}?tab=page&team=bean-there`)
    expect(projectRoute(PID, { team: 'a b/c' })).toBe(`/project/${PID}?team=a%20b%2Fc`)
    expect(projectRoute('p/q r', { tab: 'files' })).toBe('/project/p%2Fq%20r?tab=files')
  })

  it('a tab is the one the address names; Page on a plan with no page, and anything unknown, is The work', () => {
    expect(resolveProjectTab('page', true)).toBe('page')
    expect(resolveProjectTab('page', false)).toBe('work')
    expect(resolveProjectTab(null, true)).toBe('work')
    expect(resolveProjectTab('', true)).toBe('work')
    expect(resolveProjectTab('nonsense', true)).toBe('work')
    for (const t of ['work', 'result', 'files', 'how'] as const) expect(resolveProjectTab(t, false)).toBe(t)
  })
})

describe('the tab is there only when a team of the plan made a page', () => {
  it('a plan whose team made a page has the Page tab, second, and ?tab=page opens it on the team\'s page in the sandboxed frame', async () => {
    boot(projectRoute(PID, { tab: 'page' }), { ...PAGE(PULSE), ...SOURCE(PULSE) })
    await screen.findByRole('heading', { name: 'Launch notes site' })
    await waitFor(() => expect(tabs()).toEqual(['The work', 'Page', 'Result', 'Files', 'How it was made']))
    expect(screen.getByRole('tab', { name: 'Page' })).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => expect(frames()).toEqual(['/view?name=site%2Findex.html&dept=pulse']))
    const frame = document.querySelector('iframe') as HTMLIFrameElement
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(frame).toHaveAttribute('title', 'Launch site')
    expect(screen.getByText('The page as it was made')).toBeInTheDocument() // the team's state is idle: not a live preview
    expect(where()).toBe(`/project/${PID}?tab=page`)
    // one team made a page: nothing to choose
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('a plan whose teams made no page has no Page tab, and ?tab=page is The work', async () => {
    boot(projectRoute(PID, { tab: 'page' }), { ...PAGE(PULSE, [NOTES]) })
    await screen.findByRole('heading', { name: 'Launch notes site' })
    await waitFor(() => expect(screen.getByRole('tab', { name: 'The work' })).toHaveAttribute('aria-selected', 'true'))
    expect(tabs()).toEqual(['The work', 'Result', 'Files', 'How it was made'])
    expect(document.querySelector('iframe')).toBeNull()
    expect(screen.queryByText('Looking for the page…')).toBeNull()
  })

  it('a team whose list cannot be read has no page to show: the tab is absent and nothing says "error"', async () => {
    boot(`/project/${PID}`, { [`GET /api/artifacts?dept=${PULSE}`]: () => new Response('{"error":{"code":"internal","message":"x"}}', { status: 500, headers: { 'Content-Type': 'application/json' } }) })
    await screen.findByRole('heading', { name: 'Launch notes site' })
    await waitFor(() => expect(urls()).toContain(`GET /api/artifacts?dept=${PULSE}`))
    await screen.findByRole('tab', { name: 'Result' })
    expect(tabs()).toEqual(['The work', 'Result', 'Files', 'How it was made'])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('asks each team of the plan once for what it made, however many steps name it, and nothing else of the page', async () => {
    boot(`/project/${PID}`, { ...PAGE(PULSE, [NOTES]), ...PAGE(BEAN, [NOTES]) }, [PULSE, BEAN, PULSE, BEAN])
    await screen.findByRole('heading', { name: 'Launch notes site' })
    await waitFor(() => expect(urls().filter((u) => u.includes('/api/artifacts')).sort()).toEqual([`GET /api/artifacts?dept=${BEAN}`, `GET /api/artifacts?dept=${PULSE}`]))
  })

  it('while the teams are still being asked, ?tab=page says it is looking, and does not draw The work in its place', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const answer = (): Promise<Response> => gate.then(() => new Response(JSON.stringify({ deliverables: [SITE], records: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    boot(projectRoute(PID, { tab: 'page' }), { [`GET /api/artifacts?dept=${PULSE}`]: answer, ...SOURCE(PULSE) })
    await screen.findByRole('heading', { name: 'Launch notes site' })
    expect(await screen.findByText('Looking for the page…')).toBeInTheDocument()
    expect(screen.queryByText('Each step')).toBeNull()
    expect(tabs()).toEqual(['The work', 'Result', 'Files', 'How it was made'])
    release()
    await waitFor(() => expect(frames()).toEqual(['/view?name=site%2Findex.html&dept=pulse']))
    expect(screen.queryByText('Looking for the page…')).toBeNull()
    expect(tabs()).toEqual(['The work', 'Page', 'Result', 'Files', 'How it was made'])
  })

  it('a team that starts its page in the middle of a step gets its tab at the next refresh of a plan that is going', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let rows: object[] = []
    boot(`/project/${PID}`, { [`GET /api/artifacts?dept=${PULSE}`]: () => new Response(JSON.stringify({ deliverables: rows, records: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }), ...SOURCE(PULSE) })
    await screen.findByRole('tab', { name: 'Result' })
    expect(tabs()).toEqual(['The work', 'Result', 'Files', 'How it was made'])
    rows = [SITE]
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAGES_REFRESH_MS + 50)
    })
    await waitFor(() => expect(tabs()).toEqual(['The work', 'Page', 'Result', 'Files', 'How it was made']))
    expect(urls().filter((u) => u === `GET /api/artifacts?dept=${PULSE}`)).toHaveLength(2)
  })

  it('a step that changes state asks the teams again at once, without waiting for the timer', async () => {
    let rows: object[] = []
    let state: 'running' | 'done' = 'running'
    const snapshot = () => {
      const snap = snapshotOf([PULSE])
      return { ...snap, nodes: snap.nodes.map((n) => (n.id === 'nd_000000000003' ? { ...n, state } : n)) }
    }
    boot(`/project/${PID}`, {
      [`GET /api/projects/${PID}`]: () => snapshot(),
      // the refresh reads only the rows after the ones it has
      [`GET /api/projects/${PID}/audit?after=2&limit=500`]: [],
      [`GET /api/projects/${PID}/messages?after=1&limit=500`]: [],
      [`GET /api/artifacts?dept=${PULSE}`]: () => new Response(JSON.stringify({ deliverables: rows, records: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
      ...SOURCE(PULSE),
    })
    await screen.findByRole('tab', { name: 'Result' })
    await waitFor(() => expect(net!.streams()).toHaveLength(1)) // the page watches the stream
    expect(tabs()).toEqual(['The work', 'Result', 'Files', 'How it was made'])
    rows = [SITE]
    state = 'done'
    act(() => net!.emit('node.updated', {}))
    await waitFor(() => expect(tabs()).toEqual(['The work', 'Page', 'Result', 'Files', 'How it was made']), { timeout: 4000 })
  })

  it('a read that fails once keeps the tab a team already earned', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let broken = false
    boot(`/project/${PID}`, {
      [`GET /api/artifacts?dept=${PULSE}`]: () =>
        broken ? new Response('{"error":{"code":"internal","message":"x"}}', { status: 500, headers: { 'Content-Type': 'application/json' } }) : new Response(JSON.stringify({ deliverables: [SITE], records: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    })
    await waitFor(() => expect(tabs()).toEqual(['The work', 'Page', 'Result', 'Files', 'How it was made']))
    broken = true
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAGES_REFRESH_MS + 50)
    })
    await waitFor(() => expect(urls().filter((u) => u === `GET /api/artifacts?dept=${PULSE}`).length).toBeGreaterThanOrEqual(2))
    expect(tabs()).toEqual(['The work', 'Page', 'Result', 'Files', 'How it was made'])
  })

  it('a finished plan is not asked again on a timer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    net = routeFetch({ ...projectPageRoutes(snapshotOf([PULSE], 'done')), ...PAGE(PULSE, [NOTES]) })
    render(
      <MemoryRouter initialEntries={[`/project/${PID}`]}>
        <Routes>
          <Route path="/project/:id" element={<ProjectScreen />} />
        </Routes>
      </MemoryRouter>,
    )
    await screen.findByRole('tab', { name: 'Result' })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAGES_REFRESH_MS * 3)
    })
    expect(urls().filter((u) => u === `GET /api/artifacts?dept=${PULSE}`)).toHaveLength(1)
  })
})

describe('whose page', () => {
  const both = { ...PAGE(PULSE), ...PAGE(BEAN, [{ ...SITE, file: 'web/home.html', label: 'Bean site' }]), ...SOURCE(PULSE), [`GET /api/artifact?name=web%2Fhome.html&dept=${BEAN}`]: () => new Response('<h1>Beans</h1>', { status: 200, headers: { 'Content-Type': 'text/plain' } }), [`GET /api/state?dept=${BEAN}&since=0`]: QUIET_STATE }

  it('with two teams that made a page, a segmented choice names them by name and starts on the first', async () => {
    boot(projectRoute(PID, { tab: 'page' }), both, [PULSE, BEAN])
    const group = await screen.findByRole('radiogroup', { name: 'Page of' })
    const radios = within(group).getAllByRole('radio')
    expect(radios.map((r) => r.textContent)).toEqual(['Pulse', 'Bean There'])
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false'])
    expect(radios.map((r) => r.getAttribute('tabindex'))).toEqual(['0', '-1'])
    await waitFor(() => expect(frames()).toEqual(['/view?name=site%2Findex.html&dept=pulse']))
  })

  it('choosing the other team shows its page and writes ?tab=page&team= in the address; the choice is not a link out of the app', async () => {
    boot(projectRoute(PID, { tab: 'page' }), both, [PULSE, BEAN])
    const group = await screen.findByRole('radiogroup', { name: 'Page of' })
    fireEvent.click(within(group).getByRole('radio', { name: 'Bean There' }))
    await waitFor(() => expect(frames()).toEqual(['/view?name=web%2Fhome.html&dept=bean-there']))
    expect(where()).toBe(`/project/${PID}?tab=page&team=bean-there`)
    expect(within(screen.getByRole('radiogroup', { name: 'Page of' })).getAllByRole('radio').map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true'])
    expect(document.querySelectorAll('a[href^="/d/"], a[href^="/console"], a[href^="/?pane"]')).toHaveLength(0)
  })

  it('the arrow keys move the choice, and the deep link ?team= opens on that team', async () => {
    boot(projectRoute(PID, { tab: 'page', team: BEAN }), both, [PULSE, BEAN])
    const group = await screen.findByRole('radiogroup', { name: 'Page of' })
    await waitFor(() => expect(frames()).toEqual(['/view?name=web%2Fhome.html&dept=bean-there']))
    const [first, second] = within(group).getAllByRole('radio')
    expect(second).toHaveAttribute('aria-checked', 'true')
    fireEvent.keyDown(second, { key: 'ArrowRight' })
    await waitFor(() => expect(first).toHaveAttribute('aria-checked', 'true'))
    expect(where()).toBe(`/project/${PID}?tab=page&team=pulse`)
    expect(first).toHaveFocus()
    fireEvent.keyDown(first, { key: 'ArrowLeft' })
    await waitFor(() => expect(second).toHaveAttribute('aria-checked', 'true'))
  })

  it('a ?team= that made no page (or is no team of the plan) is the first team that did', async () => {
    boot(projectRoute(PID, { tab: 'page', team: 'nobody' }), both, [PULSE, BEAN])
    await screen.findByRole('radiogroup', { name: 'Page of' })
    await waitFor(() => expect(frames()).toEqual(['/view?name=site%2Findex.html&dept=pulse']))
  })

  it('only the teams that made a page are offered: a team of the plan with none is not in the choice', async () => {
    boot(projectRoute(PID, { tab: 'page' }), { ...PAGE(PULSE, [NOTES]), ...PAGE(BEAN, [{ ...SITE, file: 'web/home.html' }]), [`GET /api/artifact?name=web%2Fhome.html&dept=${BEAN}`]: () => new Response('<h1>Beans</h1>', { status: 200, headers: { 'Content-Type': 'text/plain' } }), [`GET /api/state?dept=${BEAN}&since=0`]: QUIET_STATE }, [PULSE, BEAN])
    await waitFor(() => expect(frames()).toEqual(['/view?name=web%2Fhome.html&dept=bean-there']))
    expect(screen.queryByRole('radiogroup')).toBeNull() // one team made a page: nothing to choose
  })
})

describe('the tab strip writes the address', () => {
  it('each tab writes its own ?tab=, replacing the entry; The work, Result, Files and How it was made all work from the address', async () => {
    boot(`/project/${PID}`, { ...PAGE(PULSE), ...SOURCE(PULSE) })
    await screen.findByRole('tab', { name: 'Page' })
    fireEvent.click(screen.getByRole('tab', { name: 'Page' }))
    await waitFor(() => expect(where()).toBe(`/project/${PID}?tab=page`))
    fireEvent.click(screen.getByRole('tab', { name: 'Result' }))
    await waitFor(() => expect(where()).toBe(`/project/${PID}?tab=result`))
    expect(screen.getByRole('tab', { name: 'Result' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('tab', { name: 'How it was made' }))
    await waitFor(() => expect(where()).toBe(`/project/${PID}?tab=how`))
    fireEvent.click(screen.getByRole('tab', { name: 'The work' }))
    await waitFor(() => expect(where()).toBe(`/project/${PID}?tab=work`))
    expect(document.querySelector('iframe')).toBeNull()
  })
})

describe('what the team page has that the project page does not', () => {
  it('there is no Asha chat on this page to ask in: no "Ask for a change" is drawn, and the plan\'s parts are plain rows, not buttons', async () => {
    const part = (sec: string, name: string, st: string) => ({ sec, name, doc: 'site', kind: 'section', person: 'mira', st, fixing: false, fixes: 0, workflows: [] })
    const state = { ...QUIET_STATE, status: 'running', page: 'landing-page', studio: { parts: [part('s1', 'Hero', 'done'), part('s2', 'Pricing', 'doing')], done: 1, total: 2, stream: [] } }
    boot(projectRoute(PID, { tab: 'page' }), { ...PAGE(PULSE), ...SOURCE(PULSE), [`GET /api/state?dept=${PULSE}&since=0`]: state })
    await waitFor(() => expect(frames()).toHaveLength(1))
    await screen.findByText('Live preview: it reloads as the team works')
    expect(screen.queryByText(/Ask for a change/)).toBeNull()
    // the plan's parts, read from the team's own run
    fireEvent.click(await screen.findByRole('button', { name: /Parts of the plan/ }))
    const hero = (await screen.findByText('Hero')).closest('.pp-row') as HTMLElement
    expect(hero.tagName).toBe('DIV')
    expect(within(hero.closest('ul') as HTMLElement).queryByRole('button')).toBeNull()
    expect(screen.getByText('Mira is writing this').closest('.pp-row')).not.toBeNull()
    // the parts of the page, read from its source: named, with no ask beside them
    fireEvent.click(await screen.findByRole('button', { name: /Parts of the page/ }))
    const launch = (await screen.findByText('Launch')).closest('li') as HTMLElement
    expect(launch).toHaveTextContent('header')
    expect(within(launch).queryByRole('button')).toBeNull()
    expect(screen.queryByRole('button', { name: /Ask for a change/ })).toBeNull()
  })
})
