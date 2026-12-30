/** Logs, Work log: every step that ended, page by page, and one of them beside the list. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { atomLogRoutes, atomRow, logRead, opsInfo } from '../test/fixtures/atomLog'
import type { WireRow } from '../test/fixtures/atomLog'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { errorEnvelope } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { closeLogs, openLogs } from '../test/openLogs'

afterEach(() => {
  vi.useRealTimers()
  closeLogs()
})
const TEAMS = [{ id: 'shop', name: 'Shop' }, { id: 'web', name: 'Web' }]
const open = (held: readonly WireRow[], afters: readonly number[] = [0], over: RouteTable = {}): Promise<Harness> =>
  openLogs({ ...settingsRoutes({ 'GET /api/departments': TEAMS }), ...atomLogRoutes(held, afters), ...over })
const many = (n: number): WireRow[] => Array.from({ length: n }, (_, i) => atomRow(i + 1))
const table = (): Promise<HTMLElement> => screen.findByRole('table', { name: 'Steps, the newest first' })
const seqs = async (): Promise<number[]> => within(await table()).getAllByRole('row').slice(1).map((r) => Number(r.firstElementChild?.textContent))
const pager = (): HTMLElement => screen.getByRole('navigation', { name: 'Steps pages' })
const next = (): void => void fireEvent.click(within(pager()).getByRole('button', { name: /next/i }))
const reads = (h: Harness): string[] => h.calls().map((c) => c.url).filter((u) => u.startsWith('/api/atoms/log'))

const FEW = [atomRow(1, { goal: 'Prices are named' }), atomRow(2, { status: 'verify_failed', check: 'charter-stamp', goal: 'Days are open', attempt: 3, reason: 'Sunday is missing', node: 'web.adaptation' }), atomRow(3, { goal: 'The page opens' })]

describe('the list', () => {
  it('has the newest first, with how each one ended and who did it', async () => {
    const h = await open(FEW)
    expect(await seqs()).toEqual([3, 2, 1])
    const second = within(await table()).getAllByRole('row')[2]
    expect(['did not pass', 'Days are open', 'Web', 'Planner', 'charter stamp', '3'].filter((x) => !second.textContent?.includes(x))).toEqual([])
    expect(h.unmatched()).toEqual([])
  })

  it('is picked by project, result and words, and an empty pick can be taken back', async () => {
    await open(FEW)
    await table()
    fireEvent.change(screen.getByRole('combobox', { name: 'Project' }), { target: { value: 'shop' } })
    expect(await seqs()).toEqual([3, 1])
    fireEvent.change(screen.getByRole('combobox', { name: 'Result' }), { target: { value: 'verify_failed' } })
    expect(screen.getByText('No step fits')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show every step' }))
    expect(await seqs()).toEqual([3, 2, 1])
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find a step' }), { target: { value: 'sunday' } })
    expect(await seqs()).toEqual([2])
  })

  it('shows 25 at a time, and another pick starts at the first page', async () => {
    await open(many(60))
    expect((await seqs()).length).toBe(25)
    next()
    expect((await seqs())[0]).toBe(35)
    fireEvent.change(screen.getByRole('combobox', { name: 'Project' }), { target: { value: 'shop' } })
    expect((await seqs())[0]).toBe(60)
  })

  it('says when no step has ended, and when it cannot be read', async () => {
    await open([])
    expect(await screen.findByText('No step has ended yet')).toBeTruthy()
    cleanup()
    closeLogs()
    let down = true
    await open(FEW, [], { 'GET /api/atoms/log?after=0&limit=500': () => (down ? errorEnvelope(500, 'internal', 'sqlite3') : logRead(FEW, 0)) })
    expect(await screen.findByText('The work log could not be read.')).toBeTruthy()
    expect(document.body.textContent).not.toContain('sqlite')
    down = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await seqs()).toEqual([3, 2, 1])
  })
})

describe('older steps', () => {
  const HELD = many(1030)
  // the newest 1,000 are read first, the 30 below only when a page needs them
  const FIRST = [30, 530, 1030]
  const last = async (): Promise<void> => {
    fireEvent.change(screen.getByRole('combobox', { name: 'Steps per page' }), { target: { value: '100' } })
    for (let i = 0; i < 9; i += 1) next()
    expect((await seqs())[0]).toBe(130)
  }
  it('are read once, when a page past the read ones is asked for', async () => {
    const h = await open(HELD, [...FIRST, 0])
    await table()
    await last()
    expect(reads(h)).not.toContain('/api/atoms/log?after=0&limit=500')
    next()
    await waitFor(async () => expect((await seqs())[0]).toBe(30))
    expect(reads(h).filter((u) => u.includes('after=0&'))).toHaveLength(1)
  })
  it('that cannot be read leave the page where it is, and the page says so', async () => {
    await open(HELD, FIRST, { 'GET /api/atoms/log?after=0&limit=500': () => errorEnvelope(500, 'internal', 'boom') })
    await table()
    await last()
    next()
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not be read/)
    expect((await seqs())[0]).toBe(130)
  })
})

it('a step that ends now comes in by itself, a moment after the server says so', async () => {
  const held = [...FEW]
  const h = await open(held, [0, 3])
  await table()
  vi.useFakeTimers()
  held.push(atomRow(4, { goal: 'The newest' }))
  h.emit('atom.updated', { atom_id: 'x' })
  h.emit('atom.updated', { atom_id: 'y' })
  await act(async () => void (await vi.advanceTimersByTimeAsync(1100)))
  vi.useRealTimers()
  expect(await seqs()).toEqual([4, 3, 2, 1])
  expect(reads(h).filter((u) => u.includes('after=3&'))).toHaveLength(1)
})

describe('one step', () => {
  const ID = String(FEW[1].atom_id)
  const STEP = {
    [`GET /api/atoms/${ID}`]: { atom_id: ID, ts_open: '2026-11-04T10:00:00Z', ts_closed: '2026-11-04T10:04:00Z', usage: { calls: 2, usd: 0.31 }, body: { owner: 'adaptation', verification: [{ method: 'charter-stamp: every day is named', met: false, evidence: 'Sunday' }, { method: 'charter-stamp: hours are named', met: true }] } },
  }
  const show = async (): Promise<HTMLElement> => {
    fireEvent.click(within(await table()).getByRole('button', { name: '2' }))
    return screen.findByRole('complementary', { name: 'Step 2' })
  }
  it('opens beside the list with what the check found, what it cost and where it belongs', async () => {
    const h = await open(FEW, [0], STEP)
    const panel = await show()
    expect(within(panel).getByRole('region', { name: 'What was found' }).textContent).toContain('Sunday is missing')
    const checks = await within(panel).findByRole('region', { name: 'The checks' })
    expect(checks.textContent).toContain('1 of 2 passed')
    expect(checks.textContent).toContain('every day is named')
    expect(panel.textContent).toContain('4 min, 2 calls, $0.31')
    expect(within(panel).getByRole('link', { name: 'Open the project' }).getAttribute('href')).toBe('/team/web')
    expect(h.unmatched()).toEqual([])
  })
  it('closes with Escape or its cross, and the focus goes back to its line', async () => {
    await open(FEW, [0], STEP)
    await show()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('complementary', { name: 'Step 2' })).toBeNull()
    expect(document.activeElement).toBe(within(await table()).getByRole('button', { name: '2' }))
    fireEvent.click(within(await show()).getByRole('button', { name: 'Close' }))
    expect(document.activeElement).toBe(within(await table()).getByRole('button', { name: '2' }))
  })
  it('still says what the log holds when the rest cannot be read', async () => {
    await open(FEW, [0], { [`GET /api/atoms/${ID}`]: () => errorEnvelope(404, 'not_found', 'no atom') })
    const panel = await show()
    expect(panel.textContent).toContain('Sunday is missing')
    expect(within(panel).queryByRole('region', { name: 'The checks' })).toBeNull()
  })
})

it('saves the steps that fit as a table file', async () => {
  const saved: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download)
  })
  URL.createObjectURL = () => 'blob:x'
  URL.revokeObjectURL = () => undefined
  await open(FEW, [0], { 'GET /api/ops/info': opsInfo(3, 3) })
  await table()
  fireEvent.click(screen.getByRole('button', { name: 'Save as a file' }))
  expect(saved).toEqual(['work-log.csv'])
  vi.restoreAllMocks()
})
