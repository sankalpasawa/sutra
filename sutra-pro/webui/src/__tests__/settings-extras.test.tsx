import { render, screen, within } from '@testing-library/react'
import { ModelEffortPicker } from '../components/ui/ModelEffortPicker'
import { wireChatPills } from '../test/fixtures/settings'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { closeSettings, openServed } from '../test/openSettings'
import { mapPill } from '../api/chatModel'
import type { AppInfo } from '../api/types'

const APP_INFO: AppInfo = { version: '0.10.0', schema: 42, dataDir: '~/.sutra-pro', connector: 'auto', engine: 'process', offline: false }

afterEach(closeSettings)

describe('<ConnectorsGroup> (served)', () => {
  it('shows each provider’s health, plan line, plan-window meters and the Test + CLI-path controls', async () => {
    const h = await openServed(settingsRoutes(), async () => {
      const { ConnectorsGroup } = await import('../screens/settings/ConnectorsGroup')
      return <ConnectorsGroup />
    })
    const cards = await screen.findAllByText('Ready')
    expect(cards.length).toBeGreaterThanOrEqual(2) // claude + codex both ready
    expect(screen.getByText('Claude Max, you@example.com, counted against your plan, not billed per call')).toBeInTheDocument()
    expect(screen.getByText('5-hour')).toBeInTheDocument()
    expect(screen.getByText('81%')).toBeInTheDocument() // the weekly window
    expect(screen.getAllByRole('button', { name: 'Test connection' }).length).toBe(2)
    expect(screen.getAllByText('Choose the command-line file').length).toBe(2)
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/connectors/status'])
  })

  it('a refused read says so and offers to read again, with no provider card', async () => {
    await openServed(settingsRoutes({ 'GET /api/connectors/status': () => new Response('{}', { status: 500 }) }), async () => {
      const { ConnectorsGroup } = await import('../screens/settings/ConnectorsGroup')
      return <ConnectorsGroup />
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be read right now')
    expect(screen.queryByText('Ready')).toBeNull()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})

describe('<AppearanceGroup> (served)', () => {
  it('offers the theme and team-avatar styles and previews five faces', async () => {
    const h = await openServed(settingsRoutes(), async () => {
      const { AppearanceGroup } = await import('../screens/settings/AppearanceGroup')
      return <AppearanceGroup />
    })
    expect(await screen.findByRole('group', { name: 'Team avatars' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Theme' })).toBeInTheDocument()
    const avatars = screen.getByRole('group', { name: 'Team avatars' })
    expect(within(avatars).getByRole('button', { name: 'Classic' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(avatars).getByRole('button', { name: 'Illustrated' })).toBeInTheDocument()
    const preview = screen.getByLabelText(/avatars preview/i)
    expect(within(preview).getAllByRole('img').length).toBe(5)
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toContain('GET /api/appearance')
  })

  it('the style the server keeps is the pressed one', async () => {
    await openServed(settingsRoutes({ 'GET /api/appearance': { version: 1, avatars: 'illustrated' } }), async () => {
      const { AppearanceGroup } = await import('../screens/settings/AppearanceGroup')
      return <AppearanceGroup />
    })
    const avatars = await screen.findByRole('group', { name: 'Team avatars' })
    expect(await within(avatars).findByRole('button', { name: 'Illustrated' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(avatars).getByRole('button', { name: 'Classic' })).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('<AboutGroup>', () => {
  it('shows the app facts and the update check with the auto toggle', async () => {
    const h = await openServed(settingsRoutes(), async () => {
      const { AboutGroup: About } = await import('../screens/settings/AboutGroup')
      return <About appInfo={APP_INFO} failed={false} />
    })
    expect(screen.getByText('0.10.0')).toBeInTheDocument()
    expect(screen.getByText('~/.sutra-pro')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Check for updates' })).toBeInTheDocument()
    expect(await screen.findByText(/You are up to date\./)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Check for updates automatically' })).toBeChecked()
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toContain('GET /api/ops/update-setting')
  })

  it('says the facts could not be read when the read failed, and shows no version', async () => {
    await openServed(settingsRoutes(), async () => {
      const { AboutGroup: About } = await import('../screens/settings/AboutGroup')
      return <About appInfo={null} failed />
    })
    expect(screen.getByRole('alert')).toHaveTextContent('could not be read right now')
    expect(await screen.findByText(/You are up to date\./)).toBeInTheDocument()
    expect(screen.queryByText('0.10.0')).toBeNull()
  })
})

describe('<ModelEffortPicker>', () => {
  it('draws the model and effort selects for a ready, pinnable pill', () => {
    const pill = mapPill(wireChatPills[0])
    render(<ModelEffortPicker sid="cs_1" pill={pill} />)
    const model = screen.getByRole('combobox', { name: 'Model' })
    expect(within(model).getByRole('option', { name: /Opus 4.8/ })).toBeInTheDocument()
    expect((model as HTMLSelectElement).value).toBe('sonnet')
    expect(screen.getByRole('combobox', { name: 'Effort' })).toBeInTheDocument()
  })

  it('shows a waiting note (no selects) when the chat still runs on the other provider', () => {
    const pill = mapPill(wireChatPills[1]) // codex, can_pick false
    render(<ModelEffortPicker sid="cs_1" pill={pill} />)
    expect(screen.getByText(/can be chosen after your next message/i)).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).toBeNull()
  })
})
