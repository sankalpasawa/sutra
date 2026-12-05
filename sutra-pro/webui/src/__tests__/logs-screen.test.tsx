import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LogsScreen } from '../screens/LogsScreen'
import { CHECK_ABOUT, DIAGNOSTICS_FILES } from '../api/logs'

/** The Health and Diagnostics tabs on their sample data (LIVE is off in tests, as in vite dev): the data is there
 *  synchronously, so each assertion runs right after the render or the click. The Atom log has no sample data: its
 *  tests run against the live harness (logs-screen-live, logs-paging, logs-older-live). */
function renderLogs(entry = '/logs') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <LogsScreen />
    </MemoryRouter>,
  )
}

describe('LogsScreen, Health', () => {
  it('lists failures first with their fix, commands as code, and what each check looks at', () => {
    renderLogs('/logs?tab=health')
    expect(screen.getByRole('tab', { name: 'Health' })).toHaveAttribute('aria-selected', 'true')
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
  })

  it("shows the app's facts in words", () => {
    renderLogs('/logs?tab=health')
    const fact = (label: string): Element | null => screen.getByText(label, { selector: 'dt' }).nextElementSibling
    expect(fact('Running for')).toHaveTextContent('2 h 3 min')
    expect(fact('Free disk space')).toHaveTextContent('40.0 GB')
    expect(fact('Atom log')).toHaveTextContent('32 rows')
    expect(fact('Data folder')).toHaveTextContent('~/.sutra-pro')
  })

  it('the health chip in the top bar names what failed and opens the Health tab', () => {
    renderLogs()
    const chip = screen.getByRole('button', { name: 'Health: 1 check failed. Show the health checks' })
    fireEvent.click(chip)
    expect(screen.getByRole('tab', { name: 'Health' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Health' })).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'Health checks' })).toBeVisible()
  })

  it('the arrow keys move between the tabs', () => {
    renderLogs()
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
  it('says what the zip holds before the download, and with no server the button says so', () => {
    renderLogs('/logs?tab=diagnostics')
    for (const f of DIAGNOSTICS_FILES) expect(screen.getByText(f.name)).toBeVisible()
    expect(screen.getByText(/the \.env file, the launch token and any key\./)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Download diagnostics' }))
    expect(screen.getByRole('status')).toHaveTextContent(
      'This preview runs without the Sutra Pro server, so there is no diagnostics file to download.',
    )
  })
})
