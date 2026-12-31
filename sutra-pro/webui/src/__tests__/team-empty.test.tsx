/** A project where nothing runs: its one box, and the request that did not reach it. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { TeamEmpty } from '../screens/team/TeamEmpty'
import { emptyBox, keepRequest } from '../lib/keptRequest'
import { errorEnvelope } from '../test/liveHarness'
import type { RouteTable } from '../test/liveHarness'
import { CSV_B64, csv, inBox, openPage, say, sendButton, words } from '../test/startKit'
import type { Page } from '../test/startKit'

let p: Page
let told: number
const open = async (over: RouteTable = {}): Promise<void> => {
  told = 0
  p = openPage(<TeamEmpty dept="p1" name="Landing page" archived={false} onSent={() => (told += 1)} />, over)
  await screen.findByRole('button', { name: '$20 budget' })
}
beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => {})
  const stray = p.net.unmatched()
  cleanup()
  p.close()
  emptyBox('p1')
  expect(stray).toEqual([])
})

it('asks what to do first and sends it to this project', async () => {
  await open({ 'POST /api/say?dept=p1': { ok: true } })
  expect(screen.getByRole('heading', { level: 1, name: 'What should Landing page do first?' })).toBeInTheDocument()
  say('A price list')
  fireEvent.click(sendButton())
  await waitFor(() => expect(told).toBe(1))
  expect(p.writes()).toEqual([['POST /api/say?dept=p1', { text: 'A price list', start: true }]])
})

it('is offered the budget that the words state', async () => {
  await open()
  say('A price list, with a budget of $8')
  fireEvent.click(screen.getByRole('button', { name: 'You wrote $8. Use it as the limit?' }))
  expect(screen.getByRole('button', { name: '$8 budget' })).toBeInTheDocument()
})

it('still holds the request that waited, sends its file again, and forgets it once it is sent', async () => {
  keepRequest('p1', 'A price list', null, [csv()], [csv('rooms.csv')])
  let no = true
  await open({ 'POST /api/teams/p1/attachments': { id: 'at1', name: 'prices.csv' }, 'POST /api/say?dept=p1': () => (no ? errorEnvelope(409, 'busy', 'x') : new Response('{}', { headers: { 'Content-Type': 'application/json' } })) })
  expect(screen.getByRole('heading', { level: 1, name: 'Your request is still here.' })).toBeInTheDocument()
  expect(words()).toHaveValue('A price list')
  expect(screen.getByText(/^One file could not be read\./)).toBeInTheDocument()
  // the one that is in the project already is there to be seen, the other one is red
  expect(screen.getAllByRole('listitem').map((l) => [l.textContent, l.className])).toEqual([['rooms.csv3 bytes', ''], ['prices.csvnot read', 'bad']])
  expect(screen.queryByRole('button', { name: 'Take rooms.csv out' })).not.toBeInTheDocument()
  fireEvent.click(sendButton())
  expect(await screen.findByRole('alert')).toHaveTextContent('Landing page is at work, or waits for your answer. A new request can begin when that is over.')
  expect(inBox('p1')).toEqual({ text: 'A price list', files: ['prices.csv'] })
  no = false
  fireEvent.click(sendButton())
  await waitFor(() => expect(told).toBe(1))
  expect(inBox('p1')).toEqual({ text: '', files: [] })
  expect(p.writes()[0]).toEqual(['POST /api/teams/p1/attachments', { name: 'prices.csv', content_b64: CSV_B64 }])
  expect(p.writes().at(-1)).toEqual(['POST /api/say?dept=p1', { text: 'A price list', start: true, files: [{ id: 'at1', name: 'prices.csv' }] }])
})

it('of a deleted project takes nothing', () => {
  p = openPage(<TeamEmpty dept="p1" name="Landing page" archived onSent={() => undefined} />)
  expect(screen.getByRole('heading', { level: 1, name: 'This project was deleted. It cannot be changed.' })).toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
})
