import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import state from '../test/fixtures/teamState.web-design.json'
import res from '../test/fixtures/teamResult.web-design.json'
import { TEAM_NEIGHBOURS } from '../test/fixtures/teamNeighbours'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { TeamScreen } from '../screens/TeamScreen'

/** A picture on the team page (its Files tab and its Result tab) is an <img> of its own bytes from a typed object URL that is let go of
 *  when it closes, never a frame on the server's /view page. */

const DEPT = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'running' }
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'
const GROUPS = 'GET /api/artifacts/groups?dept=web-design'
const RECORD = 'GET /api/run-output?dept=web-design&id=rr-build-1'
const row0 = res.groups.groups[0].rows[0]
const ONE_RUN = { ...res.groups, groups: [{ ...res.groups.groups[0], rows: [{ ...row0, real_runs: row0.real_runs.slice(0, 1) }] }] }
const BYTES = new Uint8Array([60, 115, 118, 103, 62])

let h: Harness | null = null
let made: Blob[] = []
let revoked: string[] = []
beforeEach(() => {
  made = []
  revoked = []
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: (b: Blob) => {
        made.push(b)
        return `blob:img-${made.length}`
      },
      revokeObjectURL: (u: string) => revoked.push(u),
    }),
  )
})
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
  vi.unstubAllGlobals()
})

function boot(extra: RouteTable, path: string, listing: object = res.listing): void {
  h = routeFetch({ ...TEAM_NEIGHBOURS, 'GET /api/departments/web-design': DEPT, [STATE]: state, [ARTS]: listing, ...extra })
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}
const urls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)
const bytes = (type = 'text/plain'): Response => new Response(BYTES, { status: 200, headers: { 'Content-Type': type } })
const pics = (...files: string[]): object => ({ deliverables: files.map((f) => ({ name: f, label: f, form: 'image', file: f, type: f })), records: [] })
const mainOf = (path: string, text: boolean) => ({ ...res.record, main_result: { path, exists: true, size: 4096, text, copied: true, lines: 0 } })

describe('team page Files tab: a picture is an <img>, never a frame', () => {
  it('a png is read by its exact URL and shown from an object URL typed image/png, which is let go of on "All files"', async () => {
    const A = 'GET /api/artifact?name=shot.png&dept=web-design'
    boot({ [A]: () => bytes() }, '/team/web-design?tab=files', pics('shot.png'))
    fireEvent.click(await screen.findByRole('button', { name: /shot\.png/ }))
    const img = (await screen.findByRole('img', { name: 'shot.png' })) as HTMLImageElement
    expect(img.getAttribute('src')).toBe('blob:img-1')
    expect(made.map((b) => b.type)).toEqual(['image/png'])
    expect(document.querySelector('iframe')).toBeNull()
    expect(urls().filter((u) => (u.startsWith('GET /api/artifact?') && !u.includes('receipts.jsonl')) || u.startsWith('GET /view'))).toEqual([A])
    expect(revoked).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'All files' }))
    await waitFor(() => expect(revoked).toEqual(['blob:img-1']))
  })

  it('an svg is an <img> typed image/svg+xml (it runs no script), not markup in the page and not a frame', async () => {
    const A = 'GET /api/artifact?name=logo.svg&dept=web-design'
    boot({ [A]: () => bytes(), 'GET /api/record?dept=web-design&art=logo.svg': () => new Response('{}', { status: 404 }) }, '/team/web-design?tab=files', pics('logo.svg'))
    fireEvent.click(await screen.findByRole('button', { name: /logo\.svg/ }))
    const img = await screen.findByRole('img', { name: 'logo.svg' })
    expect(img.tagName).toBe('IMG')
    expect(made.map((b) => b.type)).toEqual(['image/svg+xml'])
    expect(document.querySelector('iframe')).toBeNull()
    expect(document.querySelector('svg[xmlns], .tr-file svg')).toBeNull()
    expect(h!.unmatched()).toEqual([])
  })

  it('a picture the server refuses says so in the one sentence of a file that cannot be shown', async () => {
    boot({ 'GET /api/artifact?name=shot.png&dept=web-design': () => new Response('too big', { status: 413 }) }, '/team/web-design?tab=files', pics('shot.png'))
    fireEvent.click(await screen.findByRole('button', { name: /shot\.png/ }))
    expect(await screen.findByText("This file can't be shown here (it may be over 2 MB).")).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'shot.png' })).toBeNull()
    expect(made).toEqual([])
  })

  it('a built page is still the sandboxed frame on /view (the only frame)', async () => {
    boot({}, '/team/web-design?tab=files', { deliverables: [{ name: 'Site', label: 'Site', form: 'page', file: 'index.html', type: 'site' }], records: [] })
    fireEvent.click(await screen.findByRole('button', { name: /Site/ }))
    await waitFor(() => expect(document.querySelector('iframe')).not.toBeNull())
    const f = document.querySelector('iframe')!
    expect(f.getAttribute('src')).toBe('/view?name=index.html&dept=web-design')
    expect(f.getAttribute('sandbox')).toBe('')
    expect(f.hasAttribute('srcdoc')).toBe(false)
  })
})

describe('team page Result tab: a picture or a drawing is an <img>, only a page is a frame', () => {
  it('a picture result is the bytes of the result route, typed by the file, in an <img>', async () => {
    const PIC = 'GET /api/run-output/result?dept=web-design&id=rr-build-1'
    boot({ [GROUPS]: ONE_RUN, [RECORD]: mainOf('chart.png', false), [PIC]: () => bytes('image/png') }, '/team/web-design?tab=result')
    const img = (await screen.findByRole('img', { name: 'chart.png' })) as HTMLImageElement
    expect(img.getAttribute('src')).toBe('blob:img-1')
    expect(made.map((b) => b.type)).toEqual(['image/png'])
    expect(urls().filter((u) => u.includes('/api/run-output/'))).toEqual([PIC])
  })

  it('an svg result is read whole from the download route and shown as an <img> typed image/svg+xml, never on /api/run-output/view', async () => {
    const DL = 'GET /api/run-output/result?dept=web-design&id=rr-build-1&download=1'
    boot({ [GROUPS]: ONE_RUN, [RECORD]: mainOf('art/drawing.svg', true), [DL]: () => bytes('application/octet-stream') }, '/team/web-design?tab=result')
    await screen.findByRole('img', { name: 'drawing.svg' })
    expect(made.map((b) => b.type)).toEqual(['image/svg+xml'])
    expect(document.querySelector('iframe')).toBeNull()
    expect(urls().filter((u) => u.includes('/api/run-output/'))).toEqual([DL])
  })
})
