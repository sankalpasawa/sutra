import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LogsScreen } from '../screens/LogsScreen'

// LIVE is false (dev boot): the Usage tab runs on the sample report in data/usageMock.ts.
function open() {
  return render(
    <MemoryRouter initialEntries={['/logs']}>
      <LogsScreen />
    </MemoryRouter>,
  )
}

describe('LogsScreen — Usage & cost tab (preview / mock mode)', () => {
  it('has a Usage & cost tab that reveals totals, the period picker and the connectors panel', () => {
    open()
    fireEvent.click(screen.getByRole('tab', { name: 'Usage & cost' }))
    const panel = screen.getByRole('tabpanel', { name: 'Usage & cost' })
    // the totals tiles (unique labels)
    expect(within(panel).getByText('Cost')).toBeInTheDocument()
    expect(within(panel).getByText('Codex tokens')).toBeInTheDocument()
    // the period picker with the four periods
    for (const label of ['Today', '7 days', '30 days', 'All']) {
      expect(within(panel).getByRole('button', { name: label })).toBeInTheDocument()
    }
    // the connectors sub-panel
    expect(within(panel).getByRole('heading', { name: 'Connectors' })).toBeInTheDocument()
    // Claude shows in the provider table and the connectors row
    expect(within(panel).getAllByText('Claude').length).toBeGreaterThan(0)
  })

  it('changes the active period when another is picked', () => {
    open()
    fireEvent.click(screen.getByRole('tab', { name: 'Usage & cost' }))
    const panel = screen.getByRole('tabpanel', { name: 'Usage & cost' })
    const sevenDays = within(panel).getByRole('button', { name: '7 days' })
    expect(sevenDays).toHaveAttribute('aria-pressed', 'true')
    const today = within(panel).getByRole('button', { name: 'Today' })
    fireEvent.click(today)
    expect(today).toHaveAttribute('aria-pressed', 'true')
    expect(sevenDays).toHaveAttribute('aria-pressed', 'false')
  })

  it('toggles the include-stub checkbox', () => {
    open()
    fireEvent.click(screen.getByRole('tab', { name: 'Usage & cost' }))
    const panel = screen.getByRole('tabpanel', { name: 'Usage & cost' })
    const stub = within(panel).getByRole('checkbox') as HTMLInputElement
    expect(stub.checked).toBe(false)
    fireEvent.click(stub)
    expect(stub.checked).toBe(true)
  })
})
