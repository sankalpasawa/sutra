import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OPEN_FAILED, OPEN_LABEL, desktopOpener, filePathUrl } from '../api/openInApp'
import { FilesView } from '../screens/team/files/FilesView'
import { mountRun } from '../test/runKit'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

/** "Open in default app" on a document's bar (D570): in the desktop app only (window.sutraDesktop.openPath, desktop/src/preload.js). In a plain browser
 *  the action is not drawn at all. A click asks the server where the file is (a read) and hands that exact full path to the app; the app's refusal is shown
 *  as the sentence it sent. Every URL is matched whole; nothing here starts a run. */

type Bridge = { openPath?: (path: string) => unknown; chooseFolder?: () => unknown; pathForFile?: () => unknown }
const setBridge = (bridge?: Bridge): void => {
  ;(window as unknown as { sutraDesktop?: unknown }).sutraDesktop = bridge
}

let h: Harness | null = null
beforeEach(() => setBridge(undefined))
afterEach(() => {
  cleanup()
  setBridge(undefined)
  const missed = h?.unmatched() ?? []
  h?.restore()
  h = null
  expect(missed).toEqual([])
})

const DEPT = 'web-design'
const ABSOLUTE = '/data/departments/web-design/runs/j2-20261201-090000-0001/prd.md'
const text = (body: string): Response => new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain' } })
const READ_PRD = `GET /api/artifact?name=prd.md&dept=${DEPT}`

function boot(extra: RouteTable = {}, { file = 'prd.md', run }: { file?: string; run?: string } = {}): void {
  const q = `dept=${DEPT}${run ? `&run=${run}` : ''}`
  h = routeFetch({
    [`GET /api/artifact?name=${encodeURIComponent(file)}&${q}`]: () => text('# The PRD'),
    [`GET /api/artifacts?${q}`]: { deliverables: [{ name: file, file, form: 'doc' }], records: [] },
    [`GET /api/artifacts/groups?${q}`]: { schema: 'artifacts-groups/1', main: null, groups: [] },
    [`GET /api/artifact?name=receipts.jsonl&${q}`]: () => new Response('', { status: 404 }),
    [`GET /api/board?${q}`]: { entries: [] },
    [`GET /api/teams/${DEPT}/files`]: { files: [], limits: {} },
    ...extra,
  })
  mountRun(<FilesView />, { state: { status: 'waiting', outcome: 'Done' }, flows: [], run, view: { tab: 'files', file } })
}
const action = (): HTMLElement | null => screen.queryByRole('button', { name: OPEN_LABEL })
/** What was asked for besides the lists of the tab. */
const reads = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`).filter((u) => /name=(prd|site)/.test(u))

describe('the action exists only where the desktop app gives the page a way to open a file', () => {
  it('in a plain browser nothing is drawn, not even a disabled button; the bar keeps Download', async () => {
    boot()
    await screen.findByRole('heading', { name: 'The PRD' })
    expect(action()).toBeNull()
    expect(screen.queryByText(OPEN_LABEL)).toBeNull()
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute('href', `/api/artifact?name=prd.md&dept=${DEPT}`)
    expect(reads().some((r) => r.includes('/file-path'))).toBe(false)
  })

  it.each([
    ['a bridge with the other two functions only', { chooseFolder: () => null, pathForFile: () => '' }],
    ['an openPath that is not a function', { openPath: 'yes' as unknown as Bridge['openPath'] }],
  ])('%s: still nothing is drawn', async (_name, bridge) => {
    setBridge(bridge)
    boot()
    await screen.findByRole('heading', { name: 'The PRD' })
    expect(action()).toBeNull()
  })

  it('with openPath on the bridge the action is drawn on the bar, beside Download, and asks nothing until it is clicked', async () => {
    setBridge({ openPath: vi.fn() })
    boot()
    await screen.findByRole('heading', { name: 'The PRD' })
    const button = action() as HTMLElement
    expect(button).toBeInTheDocument()
    expect(within(button.parentElement as HTMLElement).getByRole('link', { name: 'Download' })).toBeInTheDocument()
    expect(button).toBeEnabled()
    expect(reads()).toEqual([READ_PRD])
  })
})

describe('a click opens the exact file', () => {
  it('asks the server where the file is, then calls openPath once with that exact full path; a good answer says nothing but is read to a screen reader', async () => {
    const openPath = vi.fn().mockResolvedValue({ ok: true, error: '' })
    setBridge({ openPath })
    boot({ [`GET /api/teams/${DEPT}/file-path?name=prd.md`]: { path: ABSOLUTE } })
    await screen.findByRole('heading', { name: 'The PRD' })
    fireEvent.click(action() as HTMLElement)
    await waitFor(() => expect(openPath).toHaveBeenCalledTimes(1))
    expect(openPath).toHaveBeenCalledWith(ABSOLUTE)
    expect(reads()).toEqual([READ_PRD, `GET /api/teams/${DEPT}/file-path?name=prd.md`])
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Opened in your default app'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(action()).toBeEnabled()
  })

  it('a saved run and a file in a folder are asked for by their exact names', async () => {
    const openPath = vi.fn().mockResolvedValue({ ok: true, error: '' })
    setBridge({ openPath })
    const path = '/data/departments/web-design/runs/j2-20261101-100000-aaaa/site/index.html'
    boot({ [`GET /api/teams/${DEPT}/file-path?name=site%2Findex.html&run=j2-20261101-100000-aaaa`]: { path } }, { file: 'site/index.html', run: 'j2-20261101-100000-aaaa' })
    await waitFor(() => expect(action()).toBeInTheDocument())
    fireEvent.click(action() as HTMLElement)
    await waitFor(() => expect(openPath).toHaveBeenCalledWith(path))
    expect(reads()).toContain(`GET /api/teams/${DEPT}/file-path?name=site%2Findex.html&run=j2-20261101-100000-aaaa`)
  })

  it('the app\'s refusal is shown as the sentence it gave, as an alert, and the action can be tried again', async () => {
    const said = 'Sutra will not open a program or a script from here. Open it from its folder if you mean to run it.'
    const openPath = vi.fn().mockResolvedValue({ ok: false, error: said })
    setBridge({ openPath })
    boot({ [`GET /api/teams/${DEPT}/file-path?name=prd.md`]: { path: ABSOLUTE } })
    await screen.findByRole('heading', { name: 'The PRD' })
    fireEvent.click(action() as HTMLElement)
    expect(await screen.findByRole('alert')).toHaveTextContent(said)
    expect(screen.getByRole('alert').textContent).toBe(said)
    expect(action()).toBeEnabled()
    expect(screen.getByRole('status')).toHaveTextContent('')
  })

  it('an answer with no sentence, an answer that is not an answer, and a bridge that throws all say that the file could not be opened', async () => {
    const answers: unknown[] = [{ ok: false }, { ok: false, error: '  ' }, undefined, 'nope', null, 7]
    const openPath = vi.fn()
    setBridge({ openPath })
    boot({ [`GET /api/teams/${DEPT}/file-path?name=prd.md`]: { path: ABSOLUTE } })
    await screen.findByRole('heading', { name: 'The PRD' })
    for (const a of answers) {
      openPath.mockResolvedValueOnce(a)
      fireEvent.click(action() as HTMLElement)
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(OPEN_FAILED))
      await waitFor(() => expect(action()).toBeEnabled())
    }
    openPath.mockRejectedValueOnce(new Error('boom'))
    fireEvent.click(action() as HTMLElement)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(OPEN_FAILED))
  })

  it('a file the server does not serve says the server\'s own sentence and never calls openPath', async () => {
    const openPath = vi.fn()
    setBridge({ openPath })
    boot({ [`GET /api/teams/${DEPT}/file-path?name=prd.md`]: () => errorEnvelope(404, 'not_found', 'a file of that project was not found') })
    await screen.findByRole('heading', { name: 'The PRD' })
    fireEvent.click(action() as HTMLElement)
    expect(await screen.findByRole('alert')).toHaveTextContent('a file of that project was not found')
    expect(openPath).not.toHaveBeenCalled()
  })

  it('an answer with no path never reaches the app', async () => {
    const openPath = vi.fn()
    setBridge({ openPath })
    boot({ [`GET /api/teams/${DEPT}/file-path?name=prd.md`]: { path: '' } })
    await screen.findByRole('heading', { name: 'The PRD' })
    fireEvent.click(action() as HTMLElement)
    expect(await screen.findByRole('alert')).toHaveTextContent(OPEN_FAILED)
    expect(openPath).not.toHaveBeenCalled()
  })

  it('with an earlier version chosen in the bar, the action opens THAT copy, not the file the viewer was given', async () => {
    const openPath = vi.fn().mockResolvedValue({ ok: true, error: '' })
    setBridge({ openPath })
    const earlier = '/data/departments/web-design/runs/j2-20261201-090000-0001/site/prd-v1.md'
    const copy = (label: string): object => ({ label, file: `site/prd-${label}.md`, workflow: null })
    boot({
      [`GET /api/artifacts/groups?dept=${DEPT}`]: { schema: 'artifacts-groups/1', main: 'prd', groups: [{ id: 'documents', label: 'Documents', rows: [{ id: 'prd', kind: 'document', name: 'PRD', file: 'site/prd-v2.md', doc_file: 'prd.md', maker: '', made_in: [], versions: [], docs: [copy('v1'), copy('v2')] }] }] },
      [`GET /api/artifact?name=site%2Fprd-v1.md&dept=${DEPT}`]: () => text('# The first PRD'),
      [`GET /api/teams/${DEPT}/file-path?name=site%2Fprd-v1.md`]: { path: earlier },
    })
    await screen.findByRole('heading', { name: 'The PRD' })
    fireEvent.change(screen.getByRole('combobox', { name: 'Version' }), { target: { value: 'site/prd-v1.md' } })
    await screen.findByRole('heading', { name: 'The first PRD' })
    fireEvent.click(action() as HTMLElement)
    await waitFor(() => expect(openPath).toHaveBeenCalledWith(earlier))
  })

  it('the sentence is about the file it was said of: another file of the bar starts clean', async () => {
    const openPath = vi.fn().mockResolvedValue({ ok: false, error: 'Sutra will not open that.' })
    setBridge({ openPath })
    boot({
      [`GET /api/artifacts?dept=${DEPT}`]: { deliverables: ['prd.md', 'hld.md'].map((file) => ({ name: file, file, form: 'doc' })), records: [] },
      [`GET /api/artifact?name=hld.md&dept=${DEPT}`]: () => text('# The HLD'),
      [`GET /api/teams/${DEPT}/file-path?name=prd.md`]: { path: ABSOLUTE },
    })
    await screen.findByRole('heading', { name: 'The PRD' })
    fireEvent.click(action() as HTMLElement)
    expect(await screen.findByRole('alert')).toHaveTextContent('Sutra will not open that.')
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Files' })).getByRole('button', { name: /hld\.md/ }))
    await screen.findByRole('heading', { name: 'The HLD' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('while it works the action says so and is off; a second click does not ask twice', async () => {
    let release: (answer: unknown) => void = () => {}
    const openPath = vi.fn().mockReturnValue(new Promise((resolve) => (release = resolve)))
    setBridge({ openPath })
    boot({ [`GET /api/teams/${DEPT}/file-path?name=prd.md`]: { path: ABSOLUTE } })
    await screen.findByRole('heading', { name: 'The PRD' })
    fireEvent.click(action() as HTMLElement)
    const busy = await screen.findByRole('button', { name: 'Opening…' })
    expect(busy).toBeDisabled()
    fireEvent.click(busy)
    release({ ok: true, error: '' })
    await waitFor(() => expect(action()).toBeEnabled())
    expect(openPath).toHaveBeenCalledTimes(1)
  })
})

describe('the bridge and the address, as pure functions', () => {
  it('desktopOpener is null unless the host carries a bridge with openPath', () => {
    expect(desktopOpener({})).toBeNull()
    expect(desktopOpener(undefined)).toBeNull()
    expect(desktopOpener(null)).toBeNull()
    expect(desktopOpener({ sutraDesktop: null })).toBeNull()
    expect(desktopOpener({ sutraDesktop: {} })).toBeNull()
    expect(desktopOpener({ sutraDesktop: { chooseFolder: () => null, pathForFile: () => '' } })).toBeNull()
    expect(desktopOpener({ sutraDesktop: { openPath: 'x' } })).toBeNull()
    expect(desktopOpener({ sutraDesktop: { openPath: () => null } })).toBeInstanceOf(Function)
  })

  it('it calls the bridge as a method with the path untouched and gives back {ok, error} however the bridge answers', async () => {
    const seen: unknown[] = []
    const bridge = {
      openPath(this: unknown, path: string) {
        seen.push([this === bridge, path])
        return Promise.resolve({ ok: true })
      },
    }
    const open = desktopOpener({ sutraDesktop: bridge })!
    expect(await open(' /a b/c.md ')).toEqual({ ok: true, error: '' })
    expect(seen).toEqual([[true, ' /a b/c.md ']])
    expect(await desktopOpener({ sutraDesktop: { openPath: () => ({ ok: false, error: ' no ' }) } })!('/x')).toEqual({ ok: false, error: 'no' })
    expect(await desktopOpener({ sutraDesktop: { openPath: () => ({ ok: 'true' }) } })!('/x')).toEqual({ ok: false, error: OPEN_FAILED })
    expect(await desktopOpener({ sutraDesktop: { openPath: () => Promise.reject(new Error('x')) } })!('/x')).toEqual({ ok: false, error: OPEN_FAILED })
    expect(await desktopOpener({ sutraDesktop: { openPath: () => { throw new Error('x') } } })!('/x')).toEqual({ ok: false, error: OPEN_FAILED })
  })

  it('filePathUrl names the team, the file and, for a saved run, the run, each encoded', () => {
    expect(filePathUrl('web-design', 'prd.md')).toBe('/api/teams/web-design/file-path?name=prd.md')
    expect(filePathUrl('web-design', 'site/index.html', 'j2-1')).toBe('/api/teams/web-design/file-path?name=site%2Findex.html&run=j2-1')
    expect(filePathUrl('a b', 'x y&z.md')).toBe('/api/teams/a%20b/file-path?name=x%20y%26z.md')
    expect(filePathUrl('web-design', 'prd.md', '')).toBe('/api/teams/web-design/file-path?name=prd.md')
  })
})
