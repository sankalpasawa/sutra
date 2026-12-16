import { fireEvent, screen, within } from '@testing-library/react'
import { wireLimits } from '../test/fixtures/settings'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { closeSettings, openSettings } from '../test/openSettings'

/** The served app: every group reads its own route and draws the answer; a write goes to its exact URL with its exact body. */
describe('Settings groups, served', () => {
  afterEach(closeSettings)

  it('lists every group in the index and draws each one from its read', async () => {
    const h = await openSettings(settingsRoutes())
    const index = screen.getByRole('navigation', { name: 'Settings groups' })
    expect(within(index).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Set up a model',
      'Connectors',
      'Models',
      'Working folder',
      'Usage & cost',
      'Limits',
      'Notifications',
      'Recurring work',
      'Notes',
      'Engine',
      'Appearance',
      'About',
    ])
    // each group waits for its own read (they land in any order), then shows what the server answered
    expect(await screen.findByText('In use: ~/Documents/my-project')).toBeInTheDocument()
    expect(await screen.findByText('About $12.40 of your $50 monthly limit')).toBeInTheDocument()
    expect(await screen.findByText('Write the pipeline summary for the week')).toBeInTheDocument()
    expect(await screen.findByText('Plain words, no jargon.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Models', level: 2 })).toBeInTheDocument()
    expect(((await screen.findByLabelText('Effort for new chats')) as HTMLSelectElement).value).toBe('high')
    const engine = document.getElementById('set-engine') as HTMLElement
    expect(await within(engine).findByText('set for all teams')).toBeInTheDocument()
    // the team select of the Engine group lists the teams of GET /api/departments (the shared team list)
    expect(await within(engine).findByRole('option', { name: 'Pulse' })).toBeInTheDocument()
    expect(h.unmatched()).toEqual([])
    expect(h.calls().every((c) => c.method === 'GET')).toBe(true)
  })

  it('the index marks the group it jumped to', async () => {
    await openSettings(settingsRoutes(), '/settings?group=notes')
    const index = screen.getByRole('navigation', { name: 'Settings groups' })
    expect(within(index).getByRole('button', { name: 'Notes' })).toHaveAttribute('aria-current', 'true')
    fireEvent.click(within(index).getByRole('button', { name: 'Limits' }))
    expect(within(index).getByRole('button', { name: 'Limits' })).toHaveAttribute('aria-current', 'true')
    expect(within(index).getByRole('button', { name: 'Notes' })).not.toHaveAttribute('aria-current')
    await screen.findByText('Plain words, no jargon.') // let the group reads land before the test ends
  })

  it('saving the limit sends PUT /api/limits with the dollars and shows the server’s answer', async () => {
    const h = await openSettings(
      settingsRoutes({
        'PUT /api/limits': () => ({ ...wireLimits, spend: { ...wireLimits.spend, limit: 25, line: 'About $12.40 of your $25 monthly limit' } }),
      }),
    )
    const limits = document.getElementById('set-limits') as HTMLElement
    fireEvent.change(await within(limits).findByLabelText('Limit in dollars'), { target: { value: '25' } })
    fireEvent.click(within(limits).getByRole('button', { name: 'Save limit' }))
    expect(await within(limits).findByText('About $12.40 of your $25 monthly limit')).toBeInTheDocument()
    const puts = h.calls().filter((c) => c.method === 'PUT')
    expect(puts).toEqual([{ method: 'PUT', url: '/api/limits', body: { monthly_usd: 25 } }])
  })
})
