/** Settings, Notes about you: written, changed, and taken away with ten seconds to think again. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { wireNotes } from '../test/fixtures/settings'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { errorEnvelope } from '../test/liveHarness'
import type { Call, Harness, RouteTable } from '../test/liveHarness'
import { closeSettings, openSettings } from '../test/openSettings'

afterEach(() => {
  vi.useRealTimers()
  closeSettings()
})
const writes = (h: Harness): Call[] => h.calls().filter((c) => c.method !== 'GET')

/** A server that keeps the notes, as the real one does. */
function open(over: RouteTable = {}): Promise<Harness> {
  const notes = (wireNotes.notes ?? []).map((n) => ({ ...n }))
  return openSettings(
    settingsRoutes({
      'GET /api/notes': () => ({ ...wireNotes, notes }),
      'POST /api/notes': (init) => (notes.push({ id: 9, expired: false, ...JSON.parse(String(init.body)) }), {}),
      'PUT /api/notes/2': (init) => (Object.assign(notes[1], JSON.parse(String(init.body))), {}),
      'DELETE /api/notes/2': () => (notes.splice(1, 1), {}),
      ...over,
    }),
    '/settings?group=notes',
  )
}
const NOTE = 'Plain words, no jargon.'
const note = (name = NOTE): Promise<HTMLElement> => screen.findByRole('group', { name })

it('adds a note, for some a last day, and says when it counts', async () => {
  const h = await open()
  const part = await screen.findByRole('region', { name: 'Your work' })
  fireEvent.change(within(part).getByRole('textbox', { name: 'New note: Your work' }), { target: { value: 'The shop moves in March.' } })
  fireEvent.click(within(part).getByRole('button', { name: 'Until…' }))
  fireEvent.change(within(part).getByLabelText('It holds until'), { target: { value: '2099-03-31' } })
  fireEvent.click(within(part).getByRole('button', { name: 'Add' }))
  expect(await screen.findByText('Added. The next run reads it.')).toBeTruthy()
  expect((await note('The shop moves in March.')).textContent).toContain('until 31 March 2099')
  expect(writes(h).map((c) => c.body)).toEqual([{ group: 'work', text: 'The shop moves in March.', expires: '2099-03-31' }])
  expect((within(part).getByRole('textbox', { name: 'New note: Your work' }) as HTMLInputElement).value).toBe('')
})

it.each(['About you', 'How you like it done'])('a note of %s can have a last day too, and is not kept without the day', async (name) => {
  const h = await open()
  const part = await screen.findByRole('region', { name })
  const box = within(part).getByRole('textbox', { name: `New note: ${name}` })
  fireEvent.change(box, { target: { value: 'Only this month.' } })
  fireEvent.click(within(part).getByRole('button', { name: 'Until…' }))
  fireEvent.submit(box)
  expect((await within(part).findByRole('alert')).textContent).toBe('Choose the last day, or take “Until” away.')
  expect(writes(h)).toEqual([])
  fireEvent.click(within(part).getByRole('button', { name: 'Take “Until” away' }))
  fireEvent.submit(box)
  await waitFor(() => expect(writes(h).map((c) => c.body)).toEqual([{ group: name === 'About you' ? 'about-you' : 'preferences', text: 'Only this month.', expires: null }]))
})

it('gives a note that is there a last day', async () => {
  const h = await open()
  fireEvent.click(within(await note()).getByRole('button', { name: 'Change this note' }))
  const line = screen.getByRole('textbox', { name: 'Change this note' }).closest('form') as HTMLElement
  fireEvent.click(within(line).getByRole('button', { name: 'Until…' }))
  fireEvent.change(within(line).getByLabelText('It holds until'), { target: { value: '2099-03-31' } })
  fireEvent.click(within(line).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(writes(h).map((c) => c.body)).toEqual([{ text: NOTE, expires: '2099-03-31' }]))
})

it('keeps the words of a note while you change another one or look at another page', async () => {
  await open()
  const pen = async (name: string): Promise<void> => void fireEvent.click(within(await note(name)).getByRole('button', { name: 'Change this note' }))
  const [first, second] = (wireNotes.notes ?? []).map((n) => String(n.text))
  await pen(first)
  fireEvent.change(screen.getByRole('textbox', { name: 'Change this note' }), { target: { value: 'New words.' } })
  await pen(second)
  const values = (): string[] => screen.getAllByRole('textbox', { name: 'Change this note' }).map((b) => (b as HTMLInputElement).value)
  expect(values()).toEqual(['New words.', second])
  fireEvent.click(screen.getByRole('link', { name: 'Look' }))
  await screen.findByRole('radiogroup', { name: 'Light or dark' })
  fireEvent.click(screen.getByRole('link', { name: /^Notes about you/ }))
  await waitFor(() => expect(values()).toEqual(['New words.', second]))
})

it('the keyboard goes on at the next line after a note is taken away, and back to the note that returned', async () => {
  await open()
  fireEvent.click(within(await note()).getByRole('button', { name: 'Take this note away' }))
  expect(document.activeElement).not.toBe(document.body)
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  const back = await note()
  await waitFor(() => expect(back.contains(document.activeElement)).toBe(true))
})

it('changes a note in its place; Escape leaves it as it was', async () => {
  const h = await open()
  fireEvent.click(within(await note()).getByRole('button', { name: 'Change this note' }))
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Change this note' }), { key: 'Escape' })
  fireEvent.click(within(await note()).getByRole('button', { name: 'Change this note' }))
  const box = screen.getByRole('textbox', { name: 'Change this note' })
  expect((box as HTMLInputElement).value).toBe(NOTE)
  fireEvent.change(box, { target: { value: 'Short words.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await note('Short words.')).toBeTruthy()
  expect(writes(h).map((c) => [c.method, c.body])).toEqual([['PUT', { text: 'Short words.', expires: null }]])
})

it('says why a note was refused, and keeps the words', async () => {
  await open({ 'POST /api/notes': () => errorEnvelope(422, 'secret', 'matched pattern sk-') })
  const box = (await screen.findByRole('textbox', { name: 'New note: About you' })) as HTMLInputElement
  fireEvent.change(box, { target: { value: 'my key is …' } })
  fireEvent.submit(box)
  expect((await screen.findByRole('alert')).textContent).toMatch(/never holds a key/)
  expect(box.value).toBe('my key is …')
  expect(document.body.textContent).not.toContain('pattern')
})

it('takes a note away only after ten seconds, and Undo brings it back', async () => {
  const h = await open()
  await note()
  vi.useFakeTimers()
  const take = (): void => void fireEvent.click(within(screen.getByRole('group', { name: NOTE })).getByRole('button', { name: 'Take this note away' }))
  take()
  expect(screen.queryByRole('group', { name: NOTE })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(screen.getByRole('group', { name: NOTE })).toBeTruthy()
  await act(async () => void (await vi.advanceTimersByTimeAsync(11_000)))
  expect(writes(h)).toEqual([])
  take()
  await act(async () => void (await vi.advanceTimersByTimeAsync(9_000)))
  expect(writes(h)).toEqual([])
  await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)))
  expect(writes(h)).toEqual([{ method: 'DELETE', url: '/api/notes/2' }])
  expect(screen.queryByRole('group', { name: NOTE })).toBeNull()
})

it('a note that could not be taken away is shown again', async () => {
  await open({ 'DELETE /api/notes/2': () => errorEnvelope(500, 'internal', 'boom') })
  await note()
  vi.useFakeTimers()
  fireEvent.click(within(screen.getByRole('group', { name: NOTE })).getByRole('button', { name: 'Take this note away' }))
  await act(async () => void (await vi.advanceTimersByTimeAsync(10_500)))
  vi.useRealTimers()
  expect((await screen.findByRole('alert')).textContent).toMatch(/still there/)
  await waitFor(() => expect(screen.getByRole('group', { name: NOTE })).toBeTruthy())
})

it('leaving the page does not bring back what you took away', async () => {
  const h = await open()
  fireEvent.click(within(await note()).getByRole('button', { name: 'Take this note away' }))
  cleanup()
  await waitFor(() => expect(writes(h)).toEqual([{ method: 'DELETE', url: '/api/notes/2' }]))
})

it('a full group takes no more', async () => {
  await open({ 'GET /api/notes': { ...wireNotes, per_group: 2 } })
  expect((await screen.findByRole('region', { name: 'How you like it done' })).textContent).toContain('It holds no more.')
  expect(screen.queryByRole('textbox', { name: 'New note: How you like it done' })).toBeNull()
})
