/** What one request may use: the usual amount of its project, three times and six times of it, or one of your own. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { BudgetChip } from '../components/ui/BudgetChip'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

let net: Harness
let sent: Array<number | null>
function Chip({ scope }: { scope?: string }): JSX.Element {
  const [usd, setUsd] = useState<number | null>(null)
  return <BudgetChip scope={scope} usd={usd} onChange={(n) => (sent.push(n), setUsd(n))} />
}
const open = (table: RouteTable = { 'GET /api/engine/settings': { effective: { usd_budget: 20 } } }, scope?: string): void => {
  sent = []
  net = routeFetch(table)
  render(<Chip scope={scope} />, { wrapper: MemoryRouter })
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
