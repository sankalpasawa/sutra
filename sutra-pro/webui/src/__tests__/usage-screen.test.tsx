import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { atomLogRoutes } from '../test/fixtures/atomLog'
import { CONNECTORS_WIRE, usageWire } from '../test/fixtures/usage'
import { errorEnvelope } from '../test/liveHarness'
import { closeLogs, openLogs } from '../test/openLogs'

/** The Usage & cost tab, served: GET /api/ops/usage?period=&include_stub= and GET /api/connectors/status answer through the live
 *  harness, every URL matched exactly. */
const USAGE = (period: string, stub: 0 | 1): string => `GET /api/ops/usage?period=${period}&include_stub=${stub}`

function routes() {
  return {
    ...atomLogRoutes([], [0]),
    [USAGE('7d', 0)]: usageWire('7d', false),
    [USAGE('today', 0)]: usageWire('today', false),
    [USAGE('7d', 1)]: usageWire('7d', true),
    'GET /api/connectors/status': CONNECTORS_WIRE,
  }
}

async function openUsage(table = routes()) {
  const h = await openLogs(table)
  fireEvent.click(screen.getByRole('tab', { name: 'Usage & cost' }))
  const panel = screen.getByRole('tabpanel', { name: 'Usage & cost' })
  return { h, panel }
}

afterEach(closeLogs)

describe('LogsScreen — Usage & cost tab (served)', () => {
  it('has a Usage & cost tab that reveals totals, the period picker and the connectors panel', async () => {
    const { h, panel } = await openUsage()
    // the totals tiles (unique labels), once the report has landed
    expect(await within(panel).findByText('Cost')).toBeInTheDocument()
    expect(within(panel).getByText('Codex tokens')).toBeInTheDocument()
    // the period picker with the four periods
    for (const label of ['Today', '7 days', '30 days', 'All']) {
      expect(within(panel).getByRole('button', { name: label })).toBeInTheDocument()
    }
    // the connectors sub-panel
    expect(await within(panel).findByRole('heading', { name: 'Connectors' })).toBeInTheDocument()
    // Claude shows in the provider table and the connectors row
    await waitFor(() => expect(within(panel).getAllByText('Claude').length).toBeGreaterThan(0))
    const urls = h.calls().map((c) => `${c.method} ${c.url}`)
    expect(urls).toContain(USAGE('7d', 0))
    expect(urls).toContain('GET /api/connectors/status')
  })

  it('picking another period reads that period (GET …?period=today&include_stub=0)', async () => {
    const { h, panel } = await openUsage()
    await within(panel).findByText('Cost')
    const sevenDays = within(panel).getByRole('button', { name: '7 days' })
    expect(sevenDays).toHaveAttribute('aria-pressed', 'true')
    const today = within(panel).getByRole('button', { name: 'Today' })
    fireEvent.click(today)
    expect(today).toHaveAttribute('aria-pressed', 'true')
    expect(sevenDays).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(h.calls().map((c) => `${c.method} ${c.url}`)).toContain(USAGE('today', 0)))
  })

  it('toggling the include-stub checkbox reads with include_stub=1', async () => {
    const { h, panel } = await openUsage()
    await within(panel).findByText('Cost')
    const stub = within(panel).getByRole('checkbox') as HTMLInputElement
    expect(stub.checked).toBe(false)
    fireEvent.click(stub)
    expect(stub.checked).toBe(true)
    await waitFor(() => expect(h.calls().map((c) => `${c.method} ${c.url}`)).toContain(USAGE('7d', 1)))
  })

  it('a refused usage read is an error with no sample numbers', async () => {
    const { panel } = await openUsage({ ...routes(), [USAGE('7d', 0)]: () => errorEnvelope(500, 'internal', 'boom') })
    expect(await within(panel).findByRole('alert')).toBeInTheDocument()
    expect(within(panel).queryByText('Cost')).toBeNull()
    expect(within(panel).queryByText('Codex tokens')).toBeNull()
  })
})
