/** Settings, Recurring work: what starts by itself, made, changed, paused, started now and removed. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { wireRecurring, wireRuns } from '../test/fixtures/settings'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { errorEnvelope } from '../test/liveHarness'
import type { Call, Harness, RouteTable } from '../test/liveHarness'
import { closeSettings, openSettings } from '../test/openSettings'

afterEach(closeSettings)
const ONE = wireRecurring[0]
const AT = `/api/recurring/${ONE.id}`
const TEXT = 'Write the pipeline summary for the week'
const writes = (h: Harness): Call[] => h.calls().filter((c) => c.method !== 'GET')
const open = (over: RouteTable = {}): Promise<Harness> => openSettings(settingsRoutes(over), '/settings?group=recurring')
const line = async (): Promise<HTMLElement> => {
  const table = await screen.findByRole('table', { name: 'Recurring work' })
  return within(table).getAllByRole('row')[1]
}
const pick = async (name: RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole('button', { name: `More for ${TEXT}` }))
  fireEvent.click(await screen.findByRole('menuitem', { name }))
}

it('says what it is, for whom, how often and how the last one went', async () => {
  const h = await open()
  const row = await line()
  expect(row.textContent).toContain(TEXT)
  expect(within(row).getByRole('link', { name: 'Pulse' }).getAttribute('href')).toBe('/team/pulse')
  expect(row.textContent).toContain('every Monday at 09:00')
  expect(row.textContent).toContain('the last time went well')
  expect(h.unmatched()).toEqual([])
})

it('starts it now, and says so when the team is busy', async () => {
  let busy = false
  const h = await open({ [`POST ${AT}/run`]: () => (busy ? errorEnvelope(409, 'busy', 'dept lock held') : { ...wireRuns[0], trigger: 'manual', result: 'working' }) })
  fireEvent.click(within(await line()).getByRole('button', { name: 'Run now' }))
  expect(await screen.findByText('Pulse has begun.')).toBeTruthy()
  busy = true
  fireEvent.click(within(await line()).getByRole('button', { name: 'Run now' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/The team is busy/)
  expect(document.body.textContent).not.toContain('lock')
  expect(writes(h)).toHaveLength(2)
})

it('pauses it and lets it go on', async () => {
  let row = { ...ONE }
  const h = await open({ 'GET /api/recurring': () => [row], [`PUT ${AT}`]: (init) => (row = { ...row, ...JSON.parse(String(init.body)) }) })
  await pick(/^Pause it/)
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Everything is paused.'))
  fireEvent.click(within(await line()).getByRole('button', { name: 'Go on' }))
  expect(await screen.findByText('It starts by itself again.')).toBeTruthy()
  expect(writes(h).map((c) => c.body)).toEqual([{ enabled: false }, { enabled: true }])
})

it('one that is paused can be run once from its menu, and stays paused', async () => {
  const h = await open({ 'GET /api/recurring': [{ ...ONE, enabled: false }], [`POST ${AT}/run`]: { ...wireRuns[0], trigger: 'manual', result: 'working' } })
  await pick(/^Run it now/)
  expect(await screen.findByText('Pulse has begun.')).toBeTruthy()
  expect(writes(h).map((c) => c.url)).toEqual([`${AT}/run`])
})

it('leads you to the team when it waits for you', async () => {
  await open({ 'GET /api/recurring': [{ ...ONE, waits_for_you: true }] })
  expect(within(await line()).getByRole('link', { name: 'Look' }).getAttribute('href')).toBe('/team/pulse')
  expect(within(await line()).queryByRole('button', { name: 'Run now' })).toBeNull()
})

it('makes a new one from the form, checked before it is sent', async () => {
  const h = await open({ 'POST /api/recurring': (init) => ({ ...ONE, id: 'rec_ffffffffffff', ...JSON.parse(String(init.body)), last_run: null }) })
  fireEvent.click(await screen.findByRole('button', { name: 'New' }))
  const dialog = await screen.findByRole('dialog', { name: 'New recurring work' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add it' }))
  expect(within(dialog).getByRole('alert').textContent).toBe('Write what the team should do each time.')
  expect(writes(h)).toEqual([])
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'What the team does each time' }), { target: { value: 'Look at the bookings.' } })
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'How often' }), { target: { value: 'week' } })
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'On' }), { target: { value: '4' } })
  fireEvent.change(within(dialog).getByLabelText('At'), { target: { value: '08:30' } })
  expect(dialog.textContent).toMatch(/First time: Friday, \d+ [A-Z][a-z]+, 08:30/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add it' }))
  expect(await screen.findByText('Added. It starts by itself from now on.')).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(writes(h).map((c) => c.body)).toEqual([{ dept_id: 'pulse', text: 'Look at the bookings.', schedule: { every: 'week', hour: 8, minute: 30, weekday: 4 } }])
  expect(screen.getByText('Look at the bookings.')).toBeTruthy()
})

it('can come back each month, and leads to New project when no team fits; what is written stays for the way back', async () => {
  const h = await open({ 'POST /api/recurring': (init) => ({ ...ONE, id: 'rec_ffffffffffff', ...JSON.parse(String(init.body)), last_run: null }) })
  fireEvent.click(await screen.findByRole('button', { name: 'New' }))
  let dialog = await screen.findByRole('dialog', { name: 'New recurring work' })
  const team = within(dialog).getByRole('combobox', { name: 'Team' })
  expect(within(team).getAllByRole('option').at(-1)?.textContent).toBe('A new project')
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'What the team does each time' }), { target: { value: 'Pay of the month.' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
  fireEvent.click(screen.getByRole('button', { name: 'New' }))
  dialog = await screen.findByRole('dialog', { name: 'New recurring work' })
  expect((within(dialog).getByRole('textbox') as HTMLTextAreaElement).value).toBe('Pay of the month.')
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'How often' }), { target: { value: 'month' } })
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'On' }), { target: { value: '31' } })
  expect(dialog.textContent).toContain('In a shorter month, on its last day.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add it' }))
  await waitFor(() => expect(writes(h).map((c) => c.body)).toEqual([{ dept_id: 'pulse', text: 'Pay of the month.', schedule: { every: 'month', hour: 9, minute: 0, day: 31 } }]))
  fireEvent.click(screen.getByRole('button', { name: 'New' }))
  expect((within(await screen.findByRole('dialog')).getByRole('textbox') as HTMLTextAreaElement).value).toBe('')
})

it('changes the words and the time of one; its team stays', async () => {
  const h = await open({ [`PUT ${AT}`]: (init) => ({ ...ONE, ...JSON.parse(String(init.body)) }) })
  await pick(/^Change it/)
  const dialog = await screen.findByRole('dialog', { name: 'Change recurring work' })
  expect((within(dialog).getByRole('combobox', { name: 'Team' }) as HTMLSelectElement).disabled).toBe(true)
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'How often' }), { target: { value: 'hour' } })
  fireEvent.change(within(dialog).getByRole('spinbutton', { name: 'Minutes past the hour' }), { target: { value: '15' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(writes(h).map((c) => c.body)).toEqual([{ text: TEXT, schedule: { every: 'hour', minute: 15 } }])
  expect((await line()).textContent).toContain('every hour, 15 minutes past')
})

it('keeps the form and what is in it when it cannot be saved', async () => {
  await open({ 'POST /api/recurring': () => errorEnvelope(500, 'internal', 'boom') })
  fireEvent.click(await screen.findByRole('button', { name: 'New' }))
  const dialog = await screen.findByRole('dialog')
  const words = within(dialog).getByRole('textbox') as HTMLTextAreaElement
  fireEvent.change(words, { target: { value: 'Look at the bookings.' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add it' }))
  expect((await within(dialog).findByRole('alert')).textContent).toBe('It could not be saved. Try again.')
  expect(words.value).toBe('Look at the bookings.')
})

it('shows its earlier runs', async () => {
  await open({ [`GET ${AT}/runs?limit=20`]: wireRuns })
  await pick(/^Earlier runs/)
  const list = await screen.findByRole('list', { name: 'Earlier runs' })
  expect(within(list).getAllByRole('listitem').map((li) => li.lastElementChild?.textContent)).toEqual(['started by itself, done', 'left out: the team was still working'])
})

it('removes it only after a yes', async () => {
  let there = true
  const h = await open({ 'GET /api/recurring': () => (there ? [ONE] : []), [`DELETE ${AT}`]: () => ((there = false), {}) })
  await pick(/^Remove/)
  const ask = await screen.findByRole('dialog', { name: 'Remove this recurring work?' })
  expect(writes(h)).toEqual([])
  fireEvent.click(within(ask).getByRole('button', { name: 'Remove it' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Nothing starts by itself.' })).toBeTruthy()
  expect(writes(h)).toEqual([{ method: 'DELETE', url: AT }])
  expect(screen.getByRole('button', { name: 'New recurring work' })).toBeTruthy()
})

it('asks for a project first when there is no team', async () => {
  await open({ 'GET /api/recurring': [], 'GET /api/departments': [] })
  expect(await screen.findByText(/Make a project first/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'New recurring work' })).toBeNull()
})
