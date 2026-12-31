/** What one request may use: the usual amount of its project, three times and six times of it, or one of your own. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { writtenBudget } from '../api/engineSettings'
import { BudgetChip } from '../components/ui/BudgetChip'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

let net: Harness
let sent: Array<number | null>
function Chip({ scope, text }: { scope?: string; text?: string }): JSX.Element {
  const [usd, setUsd] = useState<number | null>(null)
  return <BudgetChip scope={scope} text={text} usd={usd} onChange={(n) => (sent.push(n), setUsd(n))} />
}
const open = (table: RouteTable = { 'GET /api/engine/settings': { effective: { usd_budget: 20 } } }, scope?: string, text?: string): void => {
  sent = []
  net = routeFetch(table)
  render(<Chip scope={scope} text={text} />, { wrapper: MemoryRouter })
}
afterEach(async () => {
  await act(async () => {})
  const stray = net.unmatched()
  cleanup()
  net.restore()
  expect(stray).toEqual([])
})

it('has its place, and claims no amount, before the usual budget is known; then it shows that of its project', async () => {
  open({ 'GET /api/engine/settings?dept=web': { effective: { usd_budget: 12 } } }, 'web')
  expect(screen.getByRole('button', { name: 'Usual budget' })).toBeDisabled()
  expect(await screen.findByRole('button', { name: '$12 budget' })).toBeInTheDocument()
})

it('claims no amount when the budget cannot be read, and still offers some', async () => {
  open({ 'GET /api/engine/settings': () => errorEnvelope(500, 'internal', 'x') })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Usual budget' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Usual budget' }))
  expect(screen.getByText(/could not be read just now\./)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('radio', { name: '$60' }))
  expect(screen.getByRole('button', { name: '$60 budget' })).toBeInTheDocument()
})

it('gives an amount to the next request, and nothing for the usual one', async () => {
  open()
  fireEvent.click(await screen.findByRole('button', { name: '$20 budget' }))
  expect(screen.getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['20', '60', '120'])
  fireEvent.click(screen.getByRole('radio', { name: '$60' }))
  expect(screen.getByRole('button', { name: '$60 budget' })).toBeInTheDocument()
  expect(screen.getByText(/You chose \$60 for this one\./)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('radio', { name: '$20' }))
  expect(sent).toEqual([60, null])
})

it('takes an amount of your own while you type, marks one it cannot take, and closes on Enter', async () => {
  open()
  const chip = await screen.findByRole('button', { name: '$20 budget' })
  fireEvent.click(chip)
  const own = screen.getByRole('textbox', { name: 'Your own amount in dollars' })
  fireEvent.change(own, { target: { value: '35' } })
  expect(sent).toEqual([35])
  fireEvent.change(own, { target: { value: '99999' } })
  expect(own).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByRole('alert')).toHaveTextContent('An amount from $1 to $10,000, please.')
  fireEvent.keyDown(own, { key: 'Enter' })
  expect(own).toBeInTheDocument() // a wrong amount does not close
  expect(sent).toEqual([35, null]) // and the usual budget stands, never the last amount that was right on the way
  fireEvent.change(own, { target: { value: '40' } })
  fireEvent.keyDown(own, { key: 'Enter' })
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(chip).toHaveFocus()
  fireEvent.click(chip)
  fireEvent.change(screen.getByRole('textbox', { name: 'Your own amount in dollars' }), { target: { value: '' } })
  expect(sent.at(-1)).toBeNull() // an emptied field is the usual budget
})

it.each([
  ['Make a game.\n\nBudget: keep it within $8. If it will cost more, build less.', 8],
  ['A playable island within the $8 budget.', 8],
  ['My budget is 12.50 dollars', 12.5],
  ['budget of $1,200', 1200],
  ['A shop where every mug is under $20', null],
  ['A budget planner. It has a page for each month and a price of $5.', null],
  ['A page for a marketing budget of $5k', null],
  ['A page for a budget of $2 million', null],
  ['A budget of $40 per month for each person', null],
  ['Budget: $0.50', null],
  ['Budget: $20000', null],
  ['', null],
])('reads the budget that a request states: %s', (text, usd) => expect(writtenBudget(text)).toBe(usd))

it('offers the budget that the request states, and takes it only when it is pressed', async () => {
  open(undefined, undefined, 'Budget: keep it within $8.')
  const offer = await screen.findByRole('button', { name: 'You wrote $8. Use it as the limit?' })
  expect(screen.getByRole('button', { name: '$20 budget' })).toBeInTheDocument()
  expect(sent).toEqual([])
  fireEvent.click(offer)
  expect(sent).toEqual([8])
  expect(screen.getByRole('button', { name: '$8 budget' })).toHaveFocus()
  expect(offer).not.toBeInTheDocument()
})

it('offers nothing when the request states the budget that it has', async () => {
  open(undefined, undefined, 'Budget: $20')
  await screen.findByRole('button', { name: '$20 budget' })
  expect(screen.queryByRole('button', { name: /You wrote/ })).toBeNull()
})
