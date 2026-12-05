import { fireEvent, screen, within } from '@testing-library/react'
import { CHECK_ABOUT, DIAGNOSTICS_FILES } from '../api/logs'
import { atomLogRoutes } from '../test/fixtures/atomLog'
import { DOCTOR_WIRE, OPS_INFO_WIRE } from '../test/fixtures/logsHealth'
import { errorEnvelope } from '../test/liveHarness'
import { closeLogs, openLogs } from '../test/openLogs'

/** The Health and Diagnostics tabs, served: GET /api/ops/doctor and GET /api/ops/info answer through the live harness (exact URLs; a URL
 *  the table does not hold fails the test). The Atom log is covered by logs-screen-live, logs-paging and logs-older-live. */
const routes = () => ({
  ...atomLogRoutes([], [0]),
  'GET /api/ops/info': OPS_INFO_WIRE,
  'GET /api/ops/doctor': DOCTOR_WIRE,
})

async function renderLogs(entry = '/logs') {
  return openLogs(routes(), { entry })
}

afterEach(closeLogs)

describe('LogsScreen, Health', () => {
  it('lists failures first with their fix, commands as code, and what each check looks at', async () => {
    const h = await renderLogs('/logs?tab=health')
    expect(screen.getByRole('tab', { name: 'Health' })).toHaveAttribute('aria-selected', 'true')
    await screen.findByText('Codex CLI')
    const items = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(items).toHaveLength(14)

    const first = items[0]
    expect(within(first).getByText('Codex CLI')).toBeInTheDocument()
    expect(within(first).getByText('Failed')).toBeInTheDocument()
    expect(within(first).getByText(CHECK_ABOUT.codex)).toBeInTheDocument()
    expect(within(first).getByText('0.98.0: not signed in')).toBeInTheDocument()
    expect(within(first).getByText('How to fix')).toBeInTheDocument()
    expect(within(first).getByText('codex login').tagName).toBe('CODE')

    expect(items.slice(1, 3).map((li) => within(li).getByText('Warning') && li.getAttribute('data-check'))).toEqual(['env_file', 'library'])
    const python = items.find((li) => li.getAttribute('data-check') === 'python') as HTMLElement
    expect(within(python).queryByText('How to fix')).toBeNull()
    const urls = h.calls().map((c) => `${c.method} ${c.url}`)
    expect(urls).toContain('GET /api/ops/doctor')
    expect(urls).toContain('GET /api/ops/info')
    expect(h.unmatched()).toEqual([])
  })

  it("shows the app's facts in words", async () => {
    await renderLogs('/logs?tab=health')
    await screen.findByText('Running for', { selector: 'dt' })
    const fact = (label: string): Element | null => screen.getByText(label, { selector: 'dt' }).nextElementSibling
    expect(fact('Running for')).toHaveTextContent('2 h 3 min')
    expect(fact('Free disk space')).toHaveTextContent('40.0 GB')
    expect(fact('Atom log')).toHaveTextContent('32 rows')
    expect(fact('Data folder')).toHaveTextContent('~/.sutra-pro')
  })

  it('the health chip in the top bar names what failed and opens the Health tab', async () => {
    await renderLogs()
    const chip = await screen.findByRole('button', { name: 'Health: 1 check failed. Show the health checks' })
    fireEvent.click(chip)
    expect(screen.getByRole('tab', { name: 'Health' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Health' })).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'Health checks' })).toBeVisible()
  })

  it('the arrow keys move between the tabs', async () => {
    await renderLogs()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Atom log' }), { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Usage & cost' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Usage & cost' }), { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Health' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Health' }), { key: 'End' })
    expect(screen.getByRole('tab', { name: 'Diagnostics' })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Diagnostics' }), { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Atom log' })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('LogsScreen, Diagnostics', () => {
  it('says what the zip holds before the download', async () => {
    await renderLogs('/logs?tab=diagnostics')
    for (const f of DIAGNOSTICS_FILES) expect(screen.getByText(f.name)).toBeVisible()
    expect(screen.getByText(/the \.env file, the launch token and any key\./)).toBeVisible()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('a refused download says why (GET /api/ops/diagnostics) and saves nothing', async () => {
    const h = await openLogs(
      { ...routes(), 'GET /api/ops/diagnostics': () => errorEnvelope(500, 'internal', 'The data folder is locked') },
      { entry: '/logs?tab=diagnostics' },
    )
    fireEvent.click(screen.getByRole('button', { name: 'Download diagnostics' }))
    expect(await screen.findByText('The diagnostics could not be prepared: The data folder is locked.')).toBeInTheDocument()
    expect(h.calls().filter((c) => c.url === '/api/ops/diagnostics')).toHaveLength(1)
  })
})
