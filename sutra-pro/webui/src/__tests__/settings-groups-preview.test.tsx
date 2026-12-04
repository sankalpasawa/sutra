import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { SettingsScreen } from '../screens/SettingsScreen'
import { PREVIEW_ONLY } from '../hooks/useSettings'

/** Vite dev / tests (no server): the groups show the sample answers synchronously, and a write sends nothing. */
describe('Settings groups in the preview', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists every group in the index and draws each one right after render', () => {
    render(
      <MemoryRouter>
        <SettingsScreen />
      </MemoryRouter>,
    )
    const index = screen.getByRole('navigation', { name: 'Settings groups' })
    expect(within(index).getAllByRole('button').map((b) => b.textContent)).toEqual([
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
    // no await: the sample answers are there on the first render
    expect(screen.getByRole('heading', { name: 'Models', level: 2 })).toBeInTheDocument()
    expect((screen.getByLabelText('Effort for new chats') as HTMLSelectElement).value).toBe('high')
    expect(screen.getByText('In use: ~/Documents/my-project')).toBeInTheDocument()
    expect(screen.getByText('About $12.40 of your $50 monthly limit')).toBeInTheDocument()
    expect(screen.getByText('Write the pipeline summary for the week')).toBeInTheDocument()
    expect(screen.getByText('Plain words, no jargon.')).toBeInTheDocument()
    expect(within(document.getElementById('set-engine') as HTMLElement).getByText('set for all teams')).toBeInTheDocument()
  })

  it('the index marks the group it jumped to', () => {
    render(
      <MemoryRouter initialEntries={['/settings?group=notes']}>
        <SettingsScreen />
      </MemoryRouter>,
    )
    const index = screen.getByRole('navigation', { name: 'Settings groups' })
    expect(within(index).getByRole('button', { name: 'Notes' })).toHaveAttribute('aria-current', 'true')
    fireEvent.click(within(index).getByRole('button', { name: 'Limits' }))
    expect(within(index).getByRole('button', { name: 'Limits' })).toHaveAttribute('aria-current', 'true')
    expect(within(index).getByRole('button', { name: 'Notes' })).not.toHaveAttribute('aria-current')
  })

  it('a write sends no request and says nothing was saved', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    render(
      <MemoryRouter>
        <SettingsScreen />
      </MemoryRouter>,
    )
    const limits = document.getElementById('set-limits') as HTMLElement
    fireEvent.change(within(limits).getByLabelText('Limit in dollars'), { target: { value: '25' } })
    fireEvent.click(within(limits).getByRole('button', { name: 'Save limit' }))
    expect(within(limits).getByText(PREVIEW_ONLY)).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
