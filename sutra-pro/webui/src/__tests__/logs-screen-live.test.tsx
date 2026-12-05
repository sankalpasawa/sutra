/** The Logs screen in the SERVED app, against the live harness: every route is answered by EXACT method + URL (src/test/liveHarness.ts), and a URL
 *  the table does not hold fails the test. The Atom log has no sample rows: a first read that fails is an error state, an empty log says so. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { vi } from 'vitest'
import { DOCTOR_OK, atomLogRoutes, atomRow, logRead, opsInfo } from '../test/fixtures/atomLog'
import type { WireRow } from '../test/fixtures/atomLog'
import { errorEnvelope } from '../test/liveHarness'
import { closeLogs, openLogs } from '../test/openLogs'

afterEach(() => {
  closeLogs()
  vi.restoreAllMocks()
})

const ROWS = [
  atomRow(1, { goal: 'the cart total matches the line items' }),
  atomRow(2, { goal: 'the checkout test passes' }),
  atomRow(3, { goal: 'the refund email is drafted', status: 'abandoned', reason: 'replaced: a newer turn opened on this node' }),
]
const READ = 'GET /api/atoms/log?after=0&limit=500'
const seqs = (): number[] => screen.getAllByRole('button', { name: /details of row/i }).map((b) => Number(b.textContent))

describe('LogsScreen, Atom log in the served app', () => {
  it('loads, then shows the rows the server sent, newest first, and never a sample row', async () => {
    const h = await openLogs(atomLogRoutes(ROWS, [0]))
    expect(screen.getByRole('status', { name: 'Loading the Atom log' })).toBeInTheDocument()
    expect(await screen.findByText('the refund email is drafted')).toBeInTheDocument()
    expect(seqs()).toEqual([3, 2, 1])
    expect(screen.queryByText('every tap target is at least 44 px')).toBeNull()
    expect(screen.queryByText(/web\.identity/)).toBeNull()
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toContain(READ)
  })

  it('an empty log on a fresh install says so, with no sample rows', async () => {
    await openLogs(atomLogRoutes([], [0]))
    expect(await screen.findByText('Nothing in the Atom log yet')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('a failed read is an error with Try again, and Try again reads again', async () => {
    let failing = true
    const h = await openLogs({
      ...atomLogRoutes(ROWS, []),
      [READ]: () => (failing ? errorEnvelope(500, 'internal', 'Something went wrong') : logRead(ROWS, 0)),
    })
    expect(await screen.findByText('The Atom log could not load')).toBeInTheDocument()
    expect(screen.getByText('The Atom log could not load (the app answered 500).')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()

    failing = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('the checkout test passes')).toBeInTheDocument()
    expect(h.calls().filter((c) => c.url === '/api/atoms/log?after=0&limit=500')).toHaveLength(2)
  })
})

describe('LogsScreen, Atom log filters and rows', () => {
  /** 32 rows over four nodes and all four states; seq%4==2 verify failed, seq%8==4 abandoned, seq%8==5 refused, seq%8==3 on web.priority. */
  const status = (s: number): string => (s % 4 === 2 ? 'verify_failed' : s % 8 === 4 ? 'abandoned' : s % 8 === 5 ? 'refused' : 'closed')
  const node = (s: number): string => (s % 8 === 3 ? 'web.priority' : s % 2 ? 'web.identity' : 'web.audit')
  const check = (s: number): string | null => (status(s) === 'closed' ? 'audience-split' : status(s) === 'verify_failed' ? (s % 8 === 2 ? 'charter-stamp' : 'tap-targets') : null)
  const MANY: WireRow[] = Array.from({ length: 32 }, (_, i) => {
    const s = i + 1
    return atomRow(s, {
      status: status(s),
      node: node(s),
      check: check(s),
      attempt: s === 30 ? 2 : undefined,
      reason: s === 30 ? 'verify failed: tap-targets: 3 buttons are 32 px tall.' : null,
    })
  })
  const newest = (pick: (s: number) => boolean): number[] => MANY.map((r) => r.seq).filter(pick).reverse()
  const PRIORITY = 'GET /api/atoms/log?after=0&limit=500&node_id=web.priority'

  async function open(): Promise<void> {
    await openLogs({
      ...atomLogRoutes(MANY, [0]),
      [PRIORITY]: () => logRead(MANY, 0).filter((r) => r.node_id === 'web.priority'),
    })
    await screen.findByRole('table', { name: 'Atom log, newest first' })
  }

  it('shows the log newest first, 25 to a page, and pages through it', async () => {
    await open()
    expect(screen.getByRole('tab', { name: 'Atom log' })).toHaveAttribute('aria-selected', 'true')
    expect(seqs()).toEqual(Array.from({ length: 25 }, (_, i) => 32 - i))
    expect(screen.getByText('1–25 of 32')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(seqs()).toEqual([7, 6, 5, 4, 3, 2, 1])
    expect(screen.getByText('26–32 of 32')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Prev' }))
    expect(seqs()[0]).toBe(32)
  })

  it('filters by state and node, says when nothing matches, and Clear filters brings every row back', async () => {
    await open()
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'verify_failed' } })
    expect(seqs()).toEqual(newest((s) => status(s) === 'verify_failed'))
    expect(seqs()).toEqual([30, 26, 22, 18, 14, 10, 6, 2])
    expect(screen.getByText('1–8 of 8')).toBeInTheDocument()
    expect(within(screen.getByRole('table')).getAllByText('Verify failed')).toHaveLength(8)

    fireEvent.change(screen.getByLabelText('Node'), { target: { value: 'web.priority' } })
    expect(await screen.findByText('No row matches these filters.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('State'), { target: { value: '' } })
    await waitFor(() => expect(seqs()).toEqual([27, 19, 11, 3]))

    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0])
    await waitFor(() => expect(seqs()).toHaveLength(25))
    expect(screen.getByLabelText('Node')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })

  it('filters by the check that ran, and "No check ran" finds the refused and abandoned rows', async () => {
    await open()
    fireEvent.change(screen.getByLabelText('Check'), { target: { value: 'charter-stamp' } })
    expect(seqs()).toEqual([26, 18, 10, 2])
    fireEvent.change(screen.getByLabelText('Check'), { target: { value: '(none)' } })
    expect(seqs()).toEqual([29, 28, 21, 20, 13, 12, 5, 4])
  })

  it('opens a row to show its reason, its check in words and its tries, and closes it again', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Show the details of row 30' }))
    expect(screen.getByText('verify failed: tap-targets: 3 buttons are 32 px tall.')).toBeInTheDocument()
    expect(screen.getByText('tap-targets — failed (exit code 1)')).toBeInTheDocument()
    expect(screen.getByText('2 of 3')).toBeInTheDocument()
    expect(screen.getByText('a-5d0c2a9e11-30')).toBeInTheDocument()

    const hide = screen.getByRole('button', { name: 'Hide the details of row 30' })
    expect(hide).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(hide)
    expect(screen.queryByText('verify failed: tap-targets: 3 buttons are 32 px tall.')).toBeNull()
  })

  it('an open row closes when the page turns', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Show the details of row 30' }))
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('button', { name: 'Prev' }))
    expect(screen.queryByRole('button', { name: 'Hide the details of row 30' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Show the details of row 30' })).toBeInTheDocument()
  })

  it('explains the four states on request', async () => {
    await open()
    fireEvent.click(screen.getByText('What the states mean'))
    expect(screen.getByText('it broke a rule before any work was done, so it never ran.')).toBeInTheDocument()
  })
})

const DOCTOR = {
  ...DOCTOR_OK,
  summary: { ok: 1, warn: 1, fail: 0, skip: 0 },
  checks: [
    { id: 'python', title: 'Python', status: 'ok', detail: '3.12.7', fix: '' },
    { id: 'chrome', title: 'Chrome', status: 'warn', detail: 'not found; Audit will judge from code only (no screenshots)', fix: 'install Google Chrome, or set its path: `sutra-pro config set chrome /path/to/chrome`' },
  ],
}
const DOCTOR_AGAIN = { ...DOCTOR, summary: { ok: 2, warn: 0, fail: 0, skip: 0 }, checks: [DOCTOR.checks[0], { ...DOCTOR.checks[1], status: 'ok', detail: '/usr/bin/google-chrome', fix: '' }] }

describe('LogsScreen, Health and Diagnostics in the served app', () => {
  it("shows the doctor's real answer, and Check again runs every check now", async () => {
    const h = await openLogs(
      { ...atomLogRoutes(ROWS, [0]), 'GET /api/ops/doctor': DOCTOR, 'GET /api/ops/doctor?refresh=1': DOCTOR_AGAIN },
      { entry: '/logs?tab=health' },
    )
    const chrome = await screen.findByText('Chrome')
    const item = chrome.closest('li') as HTMLElement
    expect(within(item).getByText('Warning')).toBeInTheDocument()
    expect(within(item).getByText('sutra-pro config set chrome /path/to/chrome').tagName).toBe('CODE')
    expect(screen.getAllByText('1 warning').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await screen.findAllByText('All 2 checks passed')).not.toHaveLength(0)
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toContain('GET /api/ops/doctor?refresh=1')
    expect(screen.getByText('/usr/bin/google-chrome')).toBeInTheDocument()
  })

  it('a failed doctor read is an error, never the sample checks', async () => {
    await openLogs(
      { ...atomLogRoutes(ROWS, [0]), 'GET /api/ops/doctor': () => errorEnvelope(500, 'internal', 'x') },
      { entry: '/logs?tab=health' },
    )
    expect(await screen.findByText('The health checks could not load (the app answered 500).')).toBeInTheDocument()
    expect(screen.queryByText('Codex CLI')).toBeNull()
    expect(screen.getByRole('button', { name: 'Health: Health unknown. Show the health checks' })).toBeInTheDocument()
  })

  it('the app facts come from GET /api/ops/info', async () => {
    await openLogs({ ...atomLogRoutes(ROWS, [0]), 'GET /api/ops/info': opsInfo(3, 3) }, { entry: '/logs?tab=health' })
    const dt = await screen.findByText('Atom log', { selector: 'dt' })
    expect(dt.nextElementSibling).toHaveTextContent('3 rows')
  })

  it('Download diagnostics fetches the zip with the token header and saves it under the server file name', async () => {
    const zip = new Blob(['PK'], { type: 'application/zip' })
    let sent: { token: string | null; cache: RequestCache | undefined } | null = null
    await openLogs(
      {
        ...atomLogRoutes(ROWS, [0]),
        'GET /api/ops/diagnostics': (init) => {
          sent = { token: new Headers(init.headers).get('X-Sutra-Token'), cache: init.cache }
          return new Response(zip, { status: 200, headers: { 'content-disposition': 'attachment; filename="sutra-pro-diagnostics-20261204T101500Z.zip"' } })
        },
      },
      { entry: '/logs?tab=diagnostics' },
    )
    const saved = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    const made = vi.fn((_blob: Blob) => 'blob:sutra/2')
    URL.createObjectURL = made
    URL.revokeObjectURL = vi.fn()
    const clicked: (string | null)[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute('download'))
    })
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Download diagnostics' }))
      expect(await screen.findByText('Your download of sutra-pro-diagnostics-20261204T101500Z.zip has started.')).toBeInTheDocument()
      expect(sent).toEqual({ token: 'test-token', cache: 'no-store' })
      expect(made).toHaveBeenCalledTimes(1)
      expect(clicked).toEqual(['sutra-pro-diagnostics-20261204T101500Z.zip'])
    } finally {
      URL.createObjectURL = saved.create
      URL.revokeObjectURL = saved.revoke
    }
  })

  it("a refused download shows the server's words and saves nothing", async () => {
    await openLogs(
      {
        ...atomLogRoutes(ROWS, [0]),
        'GET /api/ops/diagnostics': () => errorEnvelope(401, 'bad_token', 'A valid X-Sutra-Token header is required for this request'),
      },
      { entry: '/logs?tab=diagnostics' },
    )
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Download diagnostics' }))
    expect(
      await screen.findByText('The diagnostics could not be prepared: A valid X-Sutra-Token header is required for this request.'),
    ).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download diagnostics' })).toBeEnabled())
    expect(click).not.toHaveBeenCalled()
  })
})
