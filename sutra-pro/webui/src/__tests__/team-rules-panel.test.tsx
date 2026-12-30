/** The rules of a team on Agent Org: written, taken away and brought back, over the server's own answers. A save that does not work loses no word. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { TeamRules } from '../screens/org/TeamRules'
import { teamRulesFixture } from '../test/fixtures/org/rules'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

const URL = '/api/departments/web/rules'
const [SHORT, DATE] = teamRulesFixture('web').rules.map((r) => r.text) as [string, string]
const ONE = SHORT, TWO = `Never: ${DATE}`
let net: Harness
/** A server that keeps the list, and says what was sent to it. */
let kept: { rules: { tag: string; text: string }[]; rev: string }
const answer = (): object => ({ ...teamRulesFixture('web'), ...kept })
const keep = ({ body }: { body?: unknown }): object => {
  kept = { rules: (JSON.parse(String(body)) as typeof kept).rules, rev: `${kept.rev}+` }
  return answer()
}
function open(over: RouteTable = {}): void {
  kept = { rules: teamRulesFixture('web').rules, rev: 'r1' }
  net = routeFetch({ [`GET ${URL}`]: answer, [`PUT ${URL}`]: keep, ...over })
  render(<TeamRules deptId="web" />)
}
const rules = (): string[] => screen.queryAllByRole('listitem').map((l) => l.textContent ?? '')
const box = (): HTMLElement => screen.getByRole('textbox', { name: 'Add a rule' })
const write = (text: string): void => {
  fireEvent.change(box(), { target: { value: text } })
  fireEvent.submit(box())
}
const puts = (): unknown[] => net.calls().filter((c) => c.method === 'PUT').map((c) => c.body)

afterEach(() => {
  cleanup()
  net.restore()
})

it('shows what the team keeps, and one more is sent with the whole list and the list it was made from', async () => {
  open()
  await waitFor(() => expect(rules()).toEqual([ONE, TWO]))
  fireEvent.change(screen.getByRole('combobox', { name: 'How the rule counts' }), { target: { value: 'ask' } })
  write('  Before   it is sent ')
  await waitFor(() => expect(rules()).toEqual([ONE, TWO, 'Ask me first: Before it is sent']))
  expect(puts()).toEqual([{ rules: [...teamRulesFixture('web').rules, { tag: 'ask', text: 'Before it is sent' }], rev: 'r1' }])
  expect(box()).toHaveValue('')
})

it('one that was taken away can be brought back, to its place', async () => {
  open()
  fireEvent.click(await screen.findByRole('button', { name: `Take this rule away: ${SHORT}` }))
  await waitFor(() => expect(rules()).toEqual([TWO]))
  fireEvent.click(within(await screen.findByRole('status')).getByRole('button', { name: 'Undo' }))
  await waitFor(() => expect(rules()).toEqual([ONE, TWO]))
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('a save that is refused leaves the rules and the words where they are, with the reason', async () => {
  open({ [`PUT ${URL}`]: errorEnvelope(422, 'validation', 'A rule can not hold a key.') })
  await waitFor(() => expect(rules()).toHaveLength(2))
  write('the key is 1234')
  expect(await screen.findByRole('alert')).toHaveTextContent('A rule can not hold a key.')
  expect(rules()).toEqual([ONE, TWO])
  expect(box()).toHaveValue('the key is 1234')
  fireEvent.click(screen.getByRole('button', { name: `Take this rule away: ${DATE}` }))
  await waitFor(() => expect(puts()).toHaveLength(2))
  expect(rules()).toEqual([ONE, TWO])
  expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
})

it('a list that another window changed is read again, and the change is made to it', async () => {
  let first = true
  open({
    [`PUT ${URL}`]: (init) => {
      if (!first) return keep(init)
      first = false
      kept = { rules: [{ tag: 'always', text: 'From the other window' }, ...kept.rules], rev: 'r2' }
      return errorEnvelope(422, 'validation', 'The rules were changed in another window.')
    },
  })
  await waitFor(() => expect(rules()).toHaveLength(2))
  fireEvent.click(screen.getByRole('button', { name: `Take this rule away: ${SHORT}` }))
  await waitFor(() => expect(rules()).toEqual(['From the other window', TWO]))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('a list that can not be read says so and can be asked for again; nothing is made up', async () => {
  let down = true
  open({ [`GET ${URL}`]: () => (down ? errorEnvelope(500, 'internal', 'down') : answer()) })
  expect(await screen.findByRole('alert')).toHaveTextContent('down')
  expect(rules()).toEqual([])
  down = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(rules()).toEqual([ONE, TWO]))
})
