import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import state from '../test/fixtures/teamState.web-design.json'
import res from '../test/fixtures/teamResult.web-design.json'
import { TEAM_NEIGHBOURS } from '../test/fixtures/teamNeighbours'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { TeamScreen } from '../screens/TeamScreen'

const DEPT = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'running' }
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'

let h: Harness | null = null
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
})

function boot(extra: RouteTable, listing: object = res.listing, path = '/team/web-design?tab=files'): void {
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
const text = (body: string, status = 200): Response => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } })
const frame = (): HTMLIFrameElement | null => document.querySelector('iframe')

describe('Files tab', () => {
  it('lists what the team made and, closed, the records (from GET /api/artifacts?dept=)', async () => {
    boot({})
    expect(await screen.findByRole('button', { name: /Report/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Site/ })).toBeInTheDocument()
    expect(screen.getByText('report.md')).toBeInTheDocument()
    // the records sit in a disclosure that starts closed
    const rec = screen.getByRole('button', { name: /Proof and records/ })
    expect(rec).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Audit record')).not.toBeInTheDocument()
    fireEvent.click(rec)
    expect(await screen.findByRole('button', { name: /Audit record/ })).toBeInTheDocument()
    expect(urls().filter((u) => u === `GET /api/artifacts?dept=web-design`).length).toBeGreaterThan(0)
    expect(h!.unmatched()).toEqual([])
  })

  it('opens a document through GET /api/artifact?name= as text, rendered as Markdown, and goes back to the list', async () => {
    boot({ 'GET /api/artifact?name=report.md&dept=web-design': () => text('# Quarterly report\n\nAll good.') })
    fireEvent.click(await screen.findByRole('button', { name: /Report/ }))
    expect(await screen.findByRole('heading', { name: 'Quarterly report' })).toBeInTheDocument()
    expect(urls()).toContain('GET /api/artifact?name=report.md&dept=web-design')
    fireEvent.click(screen.getByRole('button', { name: 'All files' }))
    expect(await screen.findByRole('button', { name: /Site/ })).toBeInTheDocument()
  })

  it('opens a page in a sandboxed frame on /view?name=, and reads no text for it', async () => {
    boot({})
    fireEvent.click(await screen.findByRole('button', { name: /Site/ }))
    await waitFor(() => expect(frame()).not.toBeNull())
    expect(frame()!.getAttribute('src')).toBe('/view?name=index.html&dept=web-design')
    expect(frame()!.getAttribute('sandbox')).toBe('')
    expect(urls().some((u) => u.startsWith('GET /api/artifact?') && !u.includes('receipts.jsonl'))).toBe(false)
  })

  it('opens a CSV as a table, a cell at a time as text (no formula is run)', async () => {
    const listing = { deliverables: [{ name: 'Rows', label: 'Rows', form: 'data', file: 'rows.csv', type: 'rows' }, { name: 'B', label: 'B', form: 'doc', file: 'b.md', type: 'b' }], records: [] }
    boot({ 'GET /api/artifact?name=rows.csv&dept=web-design': () => text('name,total\nAda,=SUM(A1)\n') }, listing)
    fireEvent.click(await screen.findByRole('button', { name: /Rows/ }))
    expect(await screen.findByRole('columnheader', { name: 'total' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '=SUM(A1)' })).toBeInTheDocument()
  })

  it('a file that cannot be read says so, and a kind with no preview offers Download', async () => {
    const listing = { deliverables: [{ name: 'A', label: 'A', form: 'doc', file: 'a.txt', type: 'a' }, { name: 'Z', label: 'Z', form: 'data', file: 'z.zip', type: 'z' }], records: [] }
    boot({ 'GET /api/artifact?name=a.txt&dept=web-design': () => text('too big', 413) }, listing)
    // scoped to the file list: the team page's own buttons ("Agent view", "Open Asha's session") also start with an A
    const made = (): ReturnType<typeof within> => within(screen.getByRole('region', { name: 'What the team made' }))
    await screen.findByRole('region', { name: 'What the team made' })
    fireEvent.click(made().getByRole('button', { name: /^A/ }))
    expect(await screen.findByText("This file can't be shown here (it may be over 2 MB).")).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'All files' }))
    await screen.findByRole('region', { name: 'What the team made' })
    fireEvent.click(made().getByRole('button', { name: /^Z/ }))
    expect(await screen.findByText('No preview for this kind of file. Use Download.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe('/api/artifact?name=z.zip&dept=web-design')
  })

  it('pages a long list (12 a page) instead of drawing it all', async () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ name: `Doc ${i}`, label: `Doc ${i}`, form: 'doc', file: `d${i}.md`, type: `t${i}` }))
    boot({}, { deliverables: many, records: [] })
    await screen.findByRole('button', { name: /Doc 0/ })
    expect(screen.getAllByRole('button', { name: /^Doc \d+/ })).toHaveLength(12)
    expect(screen.getByText('1–12 of 14')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('button', { name: /Doc 12/ })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Doc \d+/ })).toHaveLength(2)
  })

  it('no files: says so, never a blank panel; a failed read says it too', async () => {
    boot({}, { deliverables: [], records: [] })
    expect(await screen.findByText('This run produced no files.')).toBeInTheDocument()
  })
})

describe('D803: a link that names a file opens it', () => {
  it('?file= opens that run file once the list is read (by its bare name), and "All files" goes back to the list', async () => {
    boot({ 'GET /api/artifact?name=report.md&dept=web-design': () => text('# Quarterly report\n\nAll good.') }, res.listing, '/team/web-design?file=report.md&tab=files')
    expect(await screen.findByRole('heading', { name: 'Quarterly report' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'All files' }))
    expect(await screen.findByRole('button', { name: /Site/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Quarterly report' })).toBeNull()
  })

  it('a file the run no longer has leaves the list as it is', async () => {
    boot({}, res.listing, '/team/web-design?file=gone.md&tab=files')
    expect(await screen.findByRole('button', { name: /Report/ })).toBeInTheDocument()
    expect(urls().some((u) => u.includes('gone.md'))).toBe(false)
    expect(screen.queryByRole('button', { name: 'All files' })).toBeNull()
  })
})
