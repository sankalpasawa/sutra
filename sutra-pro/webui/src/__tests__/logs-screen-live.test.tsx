import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LogsScreen } from '../screens/LogsScreen'
import { api } from '../api/client'

// The served app: LIVE on, every route answered by a stub that follows the backend's contract.
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

const answerWith = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })

/** AtomLogRow (orchestrator/models.py:673-681) with a LedgerRow body (library/atom.py:748-768). */
function row(seq: number, goal: string, status = 'closed') {
  const at = 1793786412 + seq * 60
  return {
    seq,
    atom_id: `a-5d0c2a9e11-${String(seq).padStart(2, '0')}`,
    node_id: 'shop.audit',
    status,
    ts: new Date(at * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    body: {
      kind: 'atom_ledger_row',
      schema_version: 1,
      atom_id: `a-5d0c2a9e11-${String(seq).padStart(2, '0')}`,
      node_id: 'shop.audit',
      department_id: 'shop',
      session_id: '5d0c2a9e11',
      goal,
      status,
      verify: status === 'closed' ? { template: 'named-test', exit_code: 0 } : null,
      attempt: status === 'closed' ? 1 : 0,
      model: 'opus',
      effort: null,
      touches: [],
      relevance: null,
      relevance_source: null,
      reason: status === 'closed' ? null : 'replaced: a newer turn opened on this node',
      ts: at,
    },
  }
}

const ROWS = [row(1, 'the cart total matches the line items'), row(2, 'the checkout test passes'), row(3, 'the refund email is drafted', 'abandoned')]

const DOCTOR = {
  ok: true,
  summary: { ok: 1, warn: 1, fail: 0, skip: 0 },
  checks: [
    { id: 'python', title: 'Python', status: 'ok', detail: '3.12.7', fix: '' },
    { id: 'chrome', title: 'Chrome', status: 'warn', detail: 'not found; Audit will judge from code only (no screenshots)', fix: 'install Google Chrome, or set its path: `sutra-pro config set chrome /path/to/chrome`' },
  ],
  checked_at: '2026-12-04T10:15:00Z',
  cached: false,
  age_s: 0,
  ttl_s: 30,
}
const DOCTOR_AGAIN = { ...DOCTOR, summary: { ok: 2, warn: 0, fail: 0, skip: 0 }, checks: [DOCTOR.checks[0], { ...DOCTOR.checks[1], status: 'ok', detail: '/usr/bin/google-chrome', fix: '' }] }

interface Server {
  rows?: unknown[]
  logStatus?: () => number
  doctorStatus?: number
  diagnostics?: () => unknown
}

function serve(s: Server = {}) {
  const rows = s.rows ?? ROWS
  const f = vi.fn(async (url: string, _init?: RequestInit) => {
    const u = new URL(url, 'http://127.0.0.1')
    if (u.pathname === '/api/ops/info') {
      const last = rows.length ? (rows[rows.length - 1] as { seq: number }).seq : 0
      return answerWith({ app: 'Sutra Pro', version: '0.9.2', schema: 41, schema_expected: 41, atom_log: { rows: rows.length, last_seq: last }, live_tasks: 0 })
    }
    if (u.pathname === '/api/atoms/log') {
      const status = s.logStatus?.() ?? 200
      if (status !== 200) return answerWith({ error: { code: 'internal', message: 'Something went wrong' } }, status)
      const after = Number(u.searchParams.get('after'))
      return answerWith(rows.filter((r) => (r as { seq: number }).seq > after).slice(0, Number(u.searchParams.get('limit'))))
    }
    if (u.pathname === '/api/ops/doctor') {
      if (s.doctorStatus) return answerWith({ error: { code: 'internal', message: 'x' } }, s.doctorStatus)
      return answerWith(u.searchParams.get('refresh') === '1' ? DOCTOR_AGAIN : DOCTOR)
    }
    if (u.pathname === '/api/ops/diagnostics' && s.diagnostics) return s.diagnostics()
    return answerWith({ error: { code: 'not_found', message: 'no route' } }, 404)
  })
  vi.stubGlobal('fetch', f)
  return f
}

function renderLogs(entry = '/logs') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <LogsScreen />
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('LogsScreen in the served app', () => {
  it('loads, then shows the rows the server sent, newest first, and never a sample row', async () => {
    serve()
    renderLogs()
    expect(screen.getByRole('status', { name: 'Loading the Atom log' })).toBeInTheDocument()
    expect(await screen.findByText('the refund email is drafted')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /details of row/i }).map((b) => Number(b.textContent))).toEqual([3, 2, 1])
    expect(screen.queryByText('every tap target is at least 44 px')).toBeNull()
    expect(screen.queryByText(/web\.identity/)).toBeNull()
  })

  it('an empty log on a fresh install says so, with no sample rows', async () => {
    serve({ rows: [] })
    renderLogs()
    expect(await screen.findByText('Nothing in the Atom log yet')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('a failed read is an error with Try again, and Try again reads again', async () => {
    let status = 500
    const f = serve({ logStatus: () => status })
    renderLogs()
    expect(await screen.findByText('The Atom log could not load')).toBeInTheDocument()
    expect(screen.getByText('The Atom log could not load (the app answered 500).')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()

    status = 200
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('the checkout test passes')).toBeInTheDocument()
    expect(f.mock.calls.filter((c) => String(c[0]).startsWith('/api/atoms/log')).length).toBeGreaterThanOrEqual(2)
  })

  it("shows the doctor's real answer, and Check again runs every check now", async () => {
    const f = serve()
    renderLogs('/logs?tab=health')
    const chrome = await screen.findByText('Chrome')
    const item = chrome.closest('li') as HTMLElement
    expect(within(item).getByText('Warning')).toBeInTheDocument()
    expect(within(item).getByText('sutra-pro config set chrome /path/to/chrome').tagName).toBe('CODE')
    expect(screen.getAllByText('1 warning').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(await screen.findAllByText('All 2 checks passed')).not.toHaveLength(0)
    expect(f.mock.calls.map((c) => c[0])).toContain('/api/ops/doctor?refresh=1')
    expect(screen.getByText('/usr/bin/google-chrome')).toBeInTheDocument()
  })

  it('a failed doctor read is an error, never the sample checks', async () => {
    serve({ doctorStatus: 500 })
    renderLogs('/logs?tab=health')
    expect(await screen.findByText('The health checks could not load (the app answered 500).')).toBeInTheDocument()
    expect(screen.queryByText('Codex CLI')).toBeNull()
    expect(screen.getByRole('button', { name: 'Health: Health unknown. Show the health checks' })).toBeInTheDocument()
  })

  it('Download diagnostics fetches the zip with the token header and saves it under the server file name', async () => {
    const zip = new Blob(['PK'], { type: 'application/zip' })
    const f = serve({
      diagnostics: () => ({
        ok: true,
        status: 200,
        blob: async () => zip,
        headers: new Headers({ 'content-disposition': 'attachment; filename="sutra-pro-diagnostics-20261204T101500Z.zip"' }),
      }),
    })
    const saved = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    const made = vi.fn((_blob: Blob) => 'blob:sutra/2')
    URL.createObjectURL = made
    URL.revokeObjectURL = vi.fn()
    const clicked: (string | null)[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute('download'))
    })
    try {
      renderLogs('/logs?tab=diagnostics')
      fireEvent.click(screen.getByRole('button', { name: 'Download diagnostics' }))
      expect(await screen.findByText('Your download of sutra-pro-diagnostics-20261204T101500Z.zip has started.')).toBeInTheDocument()
      const call = f.mock.calls.find((c) => c[0] === '/api/ops/diagnostics')
      expect(call?.[1]).toEqual({ headers: { 'X-Sutra-Token': api.token }, cache: 'no-store' })
      expect(made).toHaveBeenCalledWith(zip)
      expect(clicked).toEqual(['sutra-pro-diagnostics-20261204T101500Z.zip'])
    } finally {
      URL.createObjectURL = saved.create
      URL.revokeObjectURL = saved.revoke
    }
  })

  it("a refused download shows the server's words and saves nothing", async () => {
    serve({ diagnostics: () => answerWith({ error: { code: 'bad_token', message: 'A valid X-Sutra-Token header is required for this request' } }, 401) })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    renderLogs('/logs?tab=diagnostics')
    fireEvent.click(screen.getByRole('button', { name: 'Download diagnostics' }))
    expect(
      await screen.findByText('The diagnostics could not be prepared: A valid X-Sutra-Token header is required for this request.'),
    ).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download diagnostics' })).toBeEnabled())
    expect(click).not.toHaveBeenCalled()
  })
})
