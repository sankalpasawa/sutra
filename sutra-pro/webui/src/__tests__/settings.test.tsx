import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SettingsScreen } from '../screens/SettingsScreen'
import { setTheme } from '../lib/theme'

describe('SettingsScreen', () => {
  afterEach(() => {
    setTheme('system') // clear the html data-theme between tests
  })

  it('renders connectors, usage totals and about from the data source', async () => {
    render(
      <MemoryRouter>
        <SettingsScreen />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: /settings & logs/i, level: 1 })).toBeInTheDocument()
    // connectors arrive from the data source (mock under test) — assert on text
    // unique to the connector cards (the version + codex's sign-in detail)
    expect(await screen.findByText('v2.1.308')).toBeInTheDocument()
    expect(screen.getByText('Signed in with ChatGPT')).toBeInTheDocument()
    // usage totals + about section labels
    expect(screen.getByText('spent')).toBeInTheDocument()
    expect(screen.getByText('Version')).toBeInTheDocument()
  })

  it('the theme control applies the chosen theme', async () => {
    render(
      <MemoryRouter>
        <SettingsScreen />
      </MemoryRouter>,
    )
    await screen.findByText('v2.1.308') // let the async data loads settle first
    const group = screen.getByRole('group', { name: 'Theme' })
    fireEvent.click(within(group).getByRole('button', { name: 'Dark' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    fireEvent.click(within(group).getByRole('button', { name: 'Light' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })
})
