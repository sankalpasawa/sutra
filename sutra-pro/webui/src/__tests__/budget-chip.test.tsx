import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { BudgetChip } from '../components/ui/BudgetChip'
import { errorEnvelope, routeFetch } from '../test/liveHarness'

describe('<BudgetChip>', () => {
  it('draws the default dollars and opens the popover with half / default / double / Custom', () => {
    render(<BudgetChip defaultUsd={20} source="default" />)
    const pill = screen.getByRole('button', { name: /\$20 budget, default, API price/i })
    expect(pill).toHaveTextContent('$20 budget')
    fireEvent.click(pill)
    const dialog = screen.getByRole('dialog', { name: 'Run budget' })
    const row = within(dialog).getByRole('group', { name: 'Budget for this request' })
    expect(within(row).getByRole('button', { name: /\$10/ })).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: /\$20\s*default/ })).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: /\$40/ })).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Custom' })).toBeInTheDocument()
  })

  it('a pick calls onChange with the dollars (null for the default) and updates the pill', () => {
    const onChange = vi.fn()
    render(<BudgetChip defaultUsd={20} source="team" onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /budget/i }))
    fireEvent.click(screen.getByRole('button', { name: /^\$40/ }))
    expect(onChange).toHaveBeenLastCalledWith(40)
    expect(screen.getByRole('button', { name: /\$40 budget, this request/i })).toBeInTheDocument()
    // picking the default again sends null (nothing rides with the request)
    fireEvent.click(screen.getByRole('button', { name: /budget/i }))
    fireEvent.click(screen.getByRole('button', { name: /\$20\s*default/ }))
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it('Custom becomes a box; a good amount applies as you type, a bad one marks it and changes nothing', () => {
    const onChange = vi.fn()
    render(<BudgetChip defaultUsd={20} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /budget/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
    const box = screen.getByRole('textbox', { name: /another amount/i })
    fireEvent.change(box, { target: { value: '35' } })
    expect(onChange).toHaveBeenLastCalledWith(35)
    onChange.mockClear()
    fireEvent.change(box, { target: { value: 'abc' } })
    expect(onChange).not.toHaveBeenCalled()
    expect(box).toHaveAttribute('aria-invalid', 'true')
  })
})

describe('<BudgetChip> reading its own default', () => {
  it('draws nothing until GET /api/engine/settings answered, then the server dollars (all teams)', async () => {
    const h = routeFetch({ 'GET /api/engine/settings': { effective: { usd_budget: 35 } } })
    try {
      render(<BudgetChip />)
      expect(screen.queryByRole('button', { name: /budget/i })).toBeNull()
      expect(await screen.findByRole('button', { name: /\$35 budget, default, API price/i })).toBeInTheDocument()
      expect(h.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['GET /api/engine/settings'])
    } finally {
      h.restore()
    }
  })

  it('reads the team budget for a scope', async () => {
    const h = routeFetch({ 'GET /api/engine/settings?dept=web': { effective: { usd_budget: 12 } } })
    try {
      render(<BudgetChip scope="web" source="team" />)
      expect(await screen.findByRole('button', { name: /\$12 budget, team default, API price/i })).toBeInTheDocument()
      expect(h.unmatched()).toEqual([])
    } finally {
      h.restore()
    }
  })

  it('when the read fails the chip falls back to the engine documented $20, never to a sample figure', async () => {
    const h = routeFetch({ 'GET /api/engine/settings': () => errorEnvelope(500, 'internal', 'down') })
    try {
      render(<BudgetChip />)
      await waitFor(() => expect(h.calls()).toHaveLength(1))
      expect(await screen.findByRole('button', { name: /\$20 budget, default, API price/i })).toBeInTheDocument()
    } finally {
      h.restore()
    }
  })
})
