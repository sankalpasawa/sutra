import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LogsScreen } from '../screens/LogsScreen'
import { CHECK_ABOUT, DIAGNOSTICS_FILES } from '../api/logs'

/** The Logs screen on its sample data (LIVE is off in tests, as in vite dev): the data is there
 *  synchronously, so each assertion runs right after the render or the click. */
function renderLogs(entry = '/logs') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <LogsScreen />
    </MemoryRouter>,
  )
}

const shownSeqs = (): number[] =>
  screen.getAllByRole('button', { name: /details of row/i }).map((b) => Number(b.textContent))

describe('LogsScreen, Atom log', () => {
  it('shows the log newest first, 25 to a page, and pages through it', () => {
    renderLogs()
    expect(screen.getByRole('heading', { name: 'Logs & diagnostics', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Atom log' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('table', { name: 'Atom log, newest first' })).toBeInTheDocument()
    expect(shownSeqs()).toEqual(Array.from({ length: 25 }, (_, i) => 32 - i))
    expect(screen.getByText('Rows 1–25 of 32, newest first')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Older' }))
    expect(shownSeqs()).toEqual([7, 6, 5, 4, 3, 2, 1])
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Older' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Newer' }))
    expect(shownSeqs()[0]).toBe(32)
  })

  it('filters by state and node, says when nothing matches, and Clear filters brings every row back', () => {
    renderLogs()
    fireEvent.change(screen.getByLabelText('State'), { target: { value: 'verify_failed' } })
    expect(shownSeqs()).toEqual([30, 26, 22, 18, 14, 10, 6, 2])
    expect(screen.getByText('Rows 1–8 of 8 that match, newest first')).toBeInTheDocument()
    const table = screen.getByRole('table')
    expect(within(table).getAllByText('Verify failed')).toHaveLength(8)

    fireEvent.change(screen.getByLabelText('Node'), { target: { value: 'web.priority' } })
    expect(screen.getByText('No row matches these filters.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('State'), { target: { value: '' } })
    expect(shownSeqs()).toEqual([27, 19, 11, 3])

    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0])
    expect(shownSeqs()).toHaveLength(25)
    expect(screen.getByLabelText('Node')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })

  it('filters by the check that ran, and "No check ran" finds the refused and abandoned rows', () => {
    renderLogs()
    fireEvent.change(screen.getByLabelText('Check'), { target: { value: 'charter-stamp' } })
    expect(shownSeqs()).toEqual([26, 18, 10, 2])
    fireEvent.change(screen.getByLabelText('Check'), { target: { value: '(none)' } })
    expect(shownSeqs()).toEqual([29, 28, 21, 20, 13, 12, 5, 4])
  })

  it("opens a row to show its reason, its check in words and its tries, and closes it again", () => {
    renderLogs()
    fireEvent.click(screen.getByRole('button', { name: 'Show the details of row 30' }))
    expect(screen.getByText('verify failed: tap-targets: 3 buttons are 32 px tall.')).toBeInTheDocument()
    expect(screen.getByText('tap-targets — failed (exit code 1)')).toBeInTheDocument()
    expect(screen.getByText('2 of 3')).toBeInTheDocument()
    expect(screen.getByText('a-7c41e09b2d-30')).toBeInTheDocument()

    const hide = screen.getByRole('button', { name: 'Hide the details of row 30' })
    expect(hide).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(hide)
    expect(screen.queryByText('verify failed: tap-targets: 3 buttons are 32 px tall.')).toBeNull()
  })

  it('explains the four states on request', () => {
    renderLogs()
    fireEvent.click(screen.getByText('What the states mean'))
    expect(screen.getByText('it broke a rule before any work was done, so it never ran.')).toBeInTheDocument()
  })
})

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
