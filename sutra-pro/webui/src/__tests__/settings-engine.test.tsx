/** Settings, Engine: every setting in its group, for every team or for one, kept at the foot until it is saved. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ENGINE_GROUPS } from '../screens/settings/engine/engineGroups'
import type { EngineSettings, EngineValue } from '../api/engineSettings'
import { wireEngineSettings } from '../test/fixtures/settings'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { errorEnvelope, jsonResponse } from '../test/liveHarness'
import type { Call, Harness, RouteTable } from '../test/liveHarness'
import { closeSettings, openSettings } from '../test/openSettings'

afterEach(closeSettings)
const writes = (h: Harness): Call[] => h.calls().filter((c) => c.method !== 'GET')

/** The engine's own answer to a change: this layer's values laid over what is below. */
function after(s: EngineSettings, layer: 'global' | 'department', raw: unknown): EngineSettings {
  const { set, unset } = JSON.parse(String(raw)) as { set: Record<string, EngineValue>; unset: string[] }
  const own = { ...s[layer], ...set }
  for (const f of unset) delete own[f]
  const next = { ...s, [layer]: own }
  return { ...next, effective: { ...next.defaults, ...next.global, ...next.department } }
}
const open = async (over: RouteTable = {}): Promise<Harness> => {
  const h = await openSettings(settingsRoutes(over), '/settings?group=engine')
  await screen.findByRole('button', { name: /^Money and time/ })
  return h
}
const group = (name: string): HTMLElement => {
  const head = screen.getByRole('button', { name: new RegExp(`^${name}`) })
  if (head.getAttribute('aria-expanded') === 'false') fireEvent.click(head)
  return screen.getByRole('region', { name: new RegExp(`^${name}`) })
}
const bar = (): HTMLElement => screen.getByRole('group', { name: 'Not saved yet' })
const save = (): void => void fireEvent.click(within(bar()).getByRole('button', { name: 'Save' }))
const PUT = 'PUT /api/engine/settings'

it('starts closed with each group in a few words, and has a control for every setting', async () => {
  const h = await open()
  expect(screen.getByRole('button', { name: /^Money and time/ }).textContent).toContain('$30 a run, no hard stop')
  for (const g of ENGINE_GROUPS) {
    const part = group(g.title)
    for (const f of g.fields) expect(part.textContent, f.field).toContain(f.label)
  }
  expect(within(group('Money and time')).getByRole('textbox', { name: 'Time for one builder' })).toHaveProperty('value', '10')
  expect(h.unmatched()).toEqual([])
})

it('keeps a change at the foot, saves only that one, and then calls it yours', async () => {
  const h = await open({ [PUT]: (init) => after(wireEngineSettings(''), 'global', init.body) })
  fireEvent.click(within(group('Building')).getByRole('radio', { name: '4' }))
  expect(bar().textContent).toContain('Builders at the same time: 4, instead of 3')
  expect(writes(h)).toEqual([])
  save()
  expect(await screen.findByText('Saved. It holds from the next run on.')).toBeTruthy()
  expect(writes(h).map((c) => c.body)).toEqual([{ set: { parallel_builders: 4 }, unset: [] }])
  expect(screen.queryByRole('group', { name: 'Not saved yet' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Put back: Builders at the same time' })).toBeTruthy()
})

it('puts a setting back to the one it came with by taking yours away', async () => {
  const h = await open({ [PUT]: (init) => after(wireEngineSettings(''), 'global', init.body) })
  fireEvent.click(within(group('Money and time')).getByRole('button', { name: 'Put back: Budget of a run' }))
  save()
  await screen.findByText('Saved. It holds from the next run on.')
  expect(writes(h).map((c) => c.body)).toEqual([{ set: {}, unset: ['usd_budget'] }])
  expect(within(group('Money and time')).getByRole('textbox', { name: 'Budget of a run' })).toHaveProperty('value', '20')
})

it('stores minutes as the engine does, and refuses what is no number at its own line', async () => {
  const h = await open({ [PUT]: (init) => after(wireEngineSettings(''), 'global', init.body) })
  const time = within(group('Money and time')).getByRole('textbox', { name: 'Time for one builder' })
  fireEvent.change(time, { target: { value: 'soon' } })
  save()
  expect(time.getAttribute('aria-invalid')).toBe('true')
  expect(writes(h)).toEqual([])
  fireEvent.change(time, { target: { value: '12' } })
  save()
  await waitFor(() => expect(writes(h).map((c) => c.body)).toEqual([{ set: { builder_timeout: 720 }, unset: [] }]))
})

it('marks the value the engine refused, and says its own least or most in the unit of the page', async () => {
  const violations = [{ path: 'set.builder_timeout', code: 'less_than_equal', message: 'Input should be less than or equal to 7200' }]
  await open({ [PUT]: () => jsonResponse({ error: { code: 'validation', message: 'The request was refused', details: { violations } } }, 422) })
  const time = within(group('Money and time')).getByRole('textbox', { name: 'Time for one builder' })
  fireEvent.change(time, { target: { value: '500' } })
  save()
  expect((await within(bar()).findByRole('alert')).textContent).toBe('A value was refused, so nothing is saved. It is marked.')
  expect(time.getAttribute('aria-invalid')).toBe('true')
  expect(within(group('Money and time')).getByRole('alert').textContent).toBe('The most is 120 minutes.')
})

it('keeps a change that is not saved for its own scope, also when you look at another one or at another page', async () => {
  await open({ 'GET /api/engine/settings?dept=pulse': wireEngineSettings('pulse') })
  fireEvent.click(within(group('Memory and reuse')).getByRole('switch', { name: 'Remember lessons' }))
  const which = screen.getByRole('combobox', { name: 'For which team' })
  fireEvent.change(which, { target: { value: 'pulse' } })
  await screen.findByText(/This team works as every team does/)
  expect(screen.queryByRole('group', { name: 'Not saved yet' })).toBeNull()
  fireEvent.change(which, { target: { value: '' } })
  expect(await screen.findByRole('group', { name: 'Not saved yet' })).toBeTruthy()
  fireEvent.click(screen.getByRole('link', { name: 'Look' }))
  await screen.findByRole('radiogroup', { name: 'Light or dark' })
  fireEvent.click(screen.getByRole('link', { name: 'Engine' }))
  expect((await screen.findByRole('group', { name: 'Not saved yet' })).textContent).toContain('Remember lessons')
})

it('a save that failed keeps the change, and Undo takes it back', async () => {
  await open({ [PUT]: () => errorEnvelope(500, 'internal', 'boom') })
  const lessons = within(group('Memory and reuse')).getByRole('switch', { name: 'Remember lessons' })
  fireEvent.click(lessons)
  save()
  expect((await within(bar()).findByRole('alert')).textContent).toBe('It could not be saved. Try again.')
  expect(lessons).toHaveProperty('checked', false)
  fireEvent.click(within(bar()).getByRole('button', { name: 'Undo' }))
  expect(lessons).toHaveProperty('checked', true)
  expect(screen.queryByRole('group', { name: 'Not saved yet' })).toBeNull()
})

it('changes one team only: its own address, and what every team has below it', async () => {
  const h = await open({ 'GET /api/engine/settings?dept=pulse': wireEngineSettings('pulse'), 'PUT /api/engine/settings?dept=pulse': (init) => after(wireEngineSettings('pulse'), 'department', init.body) })
  fireEvent.change(screen.getByRole('combobox', { name: 'For which team' }), { target: { value: 'pulse' } })
  await waitFor(() => expect(h.calls().map((c) => c.url)).toContain('/api/engine/settings?dept=pulse'))
  await screen.findByText(/This team works as every team does/)
  const decide = within(group('Answers and records')).getByRole('switch', { name: 'Decide for me' })
  fireEvent.click(decide)
  save()
  await waitFor(() => expect(writes(h)).toEqual([{ method: 'PUT', url: '/api/engine/settings?dept=pulse', body: { set: { decide_for_me: true }, unset: [] } }]))
  expect(await screen.findByText('yours, for this team')).toBeTruthy()
})

it('shows only what you changed when you ask, and says when that is nothing', async () => {
  await open()
  fireEvent.click(screen.getByRole('radio', { name: 'What I changed 1' }))
  expect(screen.getByRole('textbox', { name: 'Budget of a run' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Safety/ })).toBeNull()
  cleanup()
  closeSettings()
  const s = wireEngineSettings('')
  await open({ 'GET /api/engine/settings': { ...s, global: {}, effective: { ...s.defaults } } })
  fireEvent.click(screen.getByRole('radio', { name: 'What I changed' }))
  expect(screen.getByText('You changed nothing here')).toBeTruthy()
})

it('says what no page can change, and where it is', async () => {
  await open()
  const safety = group('Safety')
  await waitFor(() => expect(safety.textContent).toContain('~/.sutra-pro/engine.json'))
  expect(safety.textContent).toContain('practice only, no mail goes out')
  expect(within(safety).queryByRole('switch')).toBeNull()
})
