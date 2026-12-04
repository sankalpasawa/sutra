import { render, screen, within } from '@testing-library/react'
import { ConnectorsGroup } from '../screens/settings/ConnectorsGroup'
import { AppearanceGroup } from '../screens/settings/AppearanceGroup'
import { AboutGroup } from '../screens/settings/AboutGroup'
import { ModelEffortPicker } from '../components/ui/ModelEffortPicker'
import { mockChatPills } from '../data/settingsMock'
import { mapPill } from '../api/chatModel'
import type { AppInfo } from '../api/types'

const APP_INFO: AppInfo = { version: '0.10.0', schema: 42, dataDir: '~/.sutra-pro', connector: 'auto', engine: 'process', offline: false }

describe('<ConnectorsGroup> (mock mode)', () => {
  it('shows each provider’s health, plan line, plan-window meters and the Test + CLI-path controls', () => {
    render(<ConnectorsGroup />)
    const cards = screen.getAllByText('Ready')
    expect(cards.length).toBeGreaterThanOrEqual(2) // claude + codex both ready in the mock
    expect(screen.getByText('Claude Max, you@example.com, counted against your plan, not billed per call')).toBeInTheDocument()
    expect(screen.getByText('5-hour')).toBeInTheDocument()
    expect(screen.getByText('81%')).toBeInTheDocument() // the weekly window
    expect(screen.getAllByRole('button', { name: 'Test connection' }).length).toBe(2)
    expect(screen.getAllByText('Choose the command-line file').length).toBe(2)
  })
})

describe('<AppearanceGroup> (mock mode)', () => {
  it('offers the theme and team-avatar styles and previews five faces', () => {
    render(<AppearanceGroup theme="system" onTheme={() => {}} />)
    expect(screen.getByRole('group', { name: 'Theme' })).toBeInTheDocument()
    const avatars = screen.getByRole('group', { name: 'Team avatars' })
    expect(within(avatars).getByRole('button', { name: 'Classic' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(avatars).getByRole('button', { name: 'Illustrated' })).toBeInTheDocument()
    const preview = screen.getByLabelText(/avatars preview/i)
    expect(within(preview).getAllByRole('img').length).toBe(5)
  })
})

describe('<AboutGroup> (mock mode)', () => {
  it('shows the app facts and the update check with the auto toggle', () => {
    render(<AboutGroup appInfo={APP_INFO} failed={false} />)
    expect(screen.getByText('0.10.0')).toBeInTheDocument()
    expect(screen.getByText('~/.sutra-pro')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check for updates' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Check for updates automatically' })).toBeChecked()
    expect(screen.getByText(/You are up to date\./)).toBeInTheDocument()
  })
})

describe('<ModelEffortPicker>', () => {
  it('draws the model and effort selects for a ready, pinnable pill', () => {
    const pill = mapPill(mockChatPills[0])
    render(<ModelEffortPicker sid="cs_1" pill={pill} />)
    const model = screen.getByRole('combobox', { name: 'Model' })
    expect(within(model).getByRole('option', { name: /Opus 4.8/ })).toBeInTheDocument()
    expect((model as HTMLSelectElement).value).toBe('sonnet')
    expect(screen.getByRole('combobox', { name: 'Effort' })).toBeInTheDocument()
  })

  it('shows a waiting note (no selects) when the chat still runs on the other provider', () => {
    const pill = mapPill(mockChatPills[1]) // codex, can_pick false
    render(<ModelEffortPicker sid="cs_1" pill={pill} />)
    expect(screen.getByText(/can be chosen after your next message/i)).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).toBeNull()
  })
})
