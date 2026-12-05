import { screen, fireEvent, within } from '@testing-library/react'
import { setTheme } from '../lib/theme'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { closeSettings, openSettings } from '../test/openSettings'

describe('SettingsScreen', () => {
  afterEach(() => {
    closeSettings()
    setTheme('system') // clear the html data-theme between tests
  })

  it('renders connectors, usage totals and about from what the server answers', async () => {
    const h = await openSettings(settingsRoutes())
    expect(screen.getByRole('heading', { name: /settings & logs/i, level: 1 })).toBeInTheDocument()
    // the connector cards: the CLI version and codex's sign-in detail come from GET /api/connectors/status
    expect(await screen.findByText('v2.1.308')).toBeInTheDocument()
    expect(screen.getByText('Signed in with ChatGPT')).toBeInTheDocument()
    // usage totals (GET /api/usage?include_stub=0&newest=true&limit=50) and the about facts (GET /api/health + /api/config)
    expect(await screen.findByText('spent')).toBeInTheDocument()
    expect(await screen.findByText('Version')).toBeInTheDocument()
    expect(await screen.findByText('0.9.0')).toBeInTheDocument()
    // every read went to its exact URL, and nothing else was asked
    const urls = h.calls().map((c) => `${c.method} ${c.url}`)
    for (const want of ['GET /api/connectors/status', 'GET /api/usage?include_stub=0&newest=true&limit=50', 'GET /api/health', 'GET /api/config', 'GET /api/departments']) {
      expect(urls).toContain(want)
    }
    expect(h.unmatched()).toEqual([])
  })

  it('the theme control applies the chosen theme', async () => {
    await openSettings(settingsRoutes())
    await screen.findByText('v2.1.308') // let the async data loads settle first
    const group = screen.getByRole('group', { name: 'Theme' })
    fireEvent.click(within(group).getByRole('button', { name: 'Dark' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    fireEvent.click(within(group).getByRole('button', { name: 'Light' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })

  it('a read the server refuses shows the honest failed state, never a sample', async () => {
    await openSettings(settingsRoutes({ 'GET /api/limits': () => new Response('{}', { status: 500 }) }))
    const limits = document.getElementById('set-limits') as HTMLElement
    expect(await within(limits).findByRole('alert')).toHaveTextContent('could not be read right now')
    expect(within(limits).queryByLabelText('Limit in dollars')).toBeNull()
  })
})
