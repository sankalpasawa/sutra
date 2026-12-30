/** The message box while the chat is not read yet, and the keys of an input method. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { LiveChat } from '../components/chat/LiveChat'
import { StandardLayout } from '../components/shell/StandardLayout'
import { sessionWire } from '../test/fixtures/chatWire'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, Json, RouteTable } from '../test/liveHarness'
import { startReads } from '../test/startKit'

const SID = 'cs_team'
let h: Harness
const open = async (over: RouteTable = {}): Promise<HTMLElement> => {
  h = routeFetch(startReads({ [`GET /api/chats/${SID}`]: sessionWire({ id: SID, kind: 'org' }) as unknown as Json, [`GET /api/chats/${SID}/messages?after=0&limit=200`]: { messages: [], next_after: 0 }, 'GET /api/projects': [], [`POST /api/chats/${SID}/direct`]: { message_id: 7, turn: 'started' }, ...over }))
  render(
    <MemoryRouter>
      <Routes>
        <Route element={<StandardLayout />}>
          <Route index element={<LiveChat sid={SID} who="Chief of Staff" />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  return screen.findByRole('textbox', { name: 'Message Chief of Staff' })
}
const sent = (): string[] => h.calls().filter((c) => c.method === 'POST').map((c) => (c.body as { text: string }).text)
beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => {})
  const stray = h.unmatched()
  cleanup()
  h.restore()
  expect(stray).toEqual([])
})

it('a chat that cannot be read says so, keeps the words that are written, and is read again when asked', async () => {
  let no = true
  const box = await open({ [`GET /api/chats/${SID}`]: () => (no ? errorEnvelope(500, 'internal', 'x') : new Response(JSON.stringify(sessionWire({ id: SID, kind: 'org' })), { headers: { 'Content-Type': 'application/json' } })) })
  expect(await screen.findByRole('alert')).toHaveTextContent('This chat could not be read. Try again')
  expect(screen.queryByText('This chat can be read, not written in.')).not.toBeInTheDocument()
  fireEvent.change(box, { target: { value: 'How far are we?' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(sent()).toEqual([])
  expect(box).toHaveValue('How far are we?')
  no = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await act(async () => {})
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: 'Send' }))
  expect(sent()).toEqual(['How far are we?'])
})

it('the Enter that takes a word of an input method sends nothing; the next one does', async () => {
  const box = await open()
  await act(async () => {})
  fireEvent.change(box, { target: { value: 'にほん' } })
  fireEvent.keyDown(box, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 })
  expect(sent()).toEqual([])
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(sent()).toEqual(['にほん'])
})

it('the first stop of the keyboard leads past the sidebar into the page', async () => {
  await open()
  const skip = screen.getByRole('button', { name: 'Go to the page' })
  expect(document.querySelector('a, button, input, textarea')).toBe(skip)
  const page = screen.getByRole('main')
  expect(page).not.toHaveAttribute('tabindex') // else a click takes the focus there, and the keys that scroll do nothing
  fireEvent.click(skip)
  expect(page).toHaveFocus()
  act(() => skip.focus())
  expect(page).not.toHaveAttribute('tabindex')
})
