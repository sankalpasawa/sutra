/** Settings, Usage and limits: what the month cost, where it went, and what holds new work back. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { wireLimits } from '../test/fixtures/settings'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { usageWire } from '../test/fixtures/usage'
import { errorEnvelope } from '../test/liveHarness'
import type { Call, Harness, RouteTable } from '../test/liveHarness'
import { closeSettings, openSettings } from '../test/openSettings'

afterEach(closeSettings)
const open = (over: RouteTable = {}): Promise<Harness> => openSettings(settingsRoutes(over), '/settings?group=usage')
const writes = (h: Harness): Call[] => h.calls().filter((c) => c.method !== 'GET')
const limits = (spend: object = {}, guard: object = {}) => ({ spend: { ...wireLimits.spend, ...spend }, guard: { ...wireLimits.guard, ...guard } })
const box = (): Promise<HTMLInputElement> => screen.findByRole('textbox', { name: 'Dollars a month' })
const type = (el: HTMLElement, value: string): void => {
  fireEvent.change(el, { target: { value } })
  fireEvent.keyDown(el, { key: 'Enter' })
}

describe('what it cost', () => {
  it('leads with the month against its limit, and shows where it went', async () => {
    const h = await open()
    expect(await screen.findByRole('heading', { level: 1, name: '$12.40 of $50 this month.' })).toBeTruthy()
    const went = await screen.findByRole('region', { name: 'Where it went' })
    expect(went.textContent).toContain('Growth')
    fireEvent.change(within(went).getByRole('combobox', { name: 'Group by' }), { target: { value: 'model' } })
    expect(went.textContent).toContain('Opus 5.6')
    expect(went.textContent).not.toContain('Growth')
    expect(h.unmatched()).toEqual([])
  })

  it('reads other days when you pick them, and the test calls only when you ask', async () => {
    const h = await open({ 'GET /api/ops/usage?period=7d&include_stub=0': usageWire('7d', false), 'GET /api/ops/usage?period=7d&include_stub=1': usageWire('7d', true) })
    fireEvent.click(await screen.findByRole('radio', { name: /7 days/i }))
    fireEvent.click(await screen.findByRole('switch', { name: 'Count test calls too' }))
    await waitFor(() => expect(h.calls().map((c) => c.url)).toContain('/api/ops/usage?period=7d&include_stub=1'))
    expect(writes(h)).toEqual([])
  })

  it('opens the dearest steps with links into the app, never to the addresses the server sends, and reads the newest calls only then', async () => {
    const h = await open()
    fireEvent.click(await screen.findByRole('button', { name: 'The steps that cost most' }))
    const table = await screen.findByRole('table', { name: 'The steps that cost most' })
    const hrefs = within(table).getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(hrefs).toContain('/team/growth?of=adaptation&side=agent')
    expect(hrefs.some((x) => x?.startsWith('/d/') || x?.startsWith('/?'))).toBe(false)
    const newest = '/api/usage?include_stub=0&newest=true&limit=50'
    expect(h.calls().map((c) => c.url)).not.toContain(newest)
    fireEvent.click(screen.getByRole('button', { name: 'The newest calls' }))
    const rows = within(await screen.findByRole('table', { name: 'The newest calls' })).getAllByRole('row')
    expect(rows.map((r) => within(r).queryAllByRole('cell').map((c) => c.textContent)).filter((r) => r.length).map((r) => r.slice(1, 4))).toEqual([['Chat with Sutra', 'gpt-5.6-luna', '3k'], ['Growth', 'Sonnet', '16k']])
    expect(rows[rows.length - 1].textContent).toMatch(/4 Dec|today|yesterday|\d\d:\d\d/)
    expect(h.calls().map((c) => c.url)).toContain(newest)
  })

  it('says that there was no call, and that a read failed, without a number', async () => {
    await open({ 'GET /api/ops/usage?period=month&include_stub=0': { period: 'month', totals: { calls: 0, usd: null } } })
    expect(await screen.findByText('No call this month.')).toBeTruthy()
    cleanup()
    closeSettings()
    await open({ 'GET /api/ops/usage?period=month&include_stub=0': () => errorEnvelope(500, 'internal', 'boom') })
    expect(await screen.findByText('The usage could not be read.')).toBeTruthy()
    expect(await screen.findByRole('heading', { level: 1, name: /of \$50 this month/ })).toBeTruthy()
  })
})

describe('the limits', () => {
  it('saves dollars on Enter, and an empty box is no limit', async () => {
    const h = await open({ 'PUT /api/limits': (init) => limits({ limit: JSON.parse(String(init.body)).monthly_usd }) })
    type(await box(), '1,250')
    expect(await screen.findByText('Saved. New work stops at $1,250 a month.')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('$12.40 of $1,250 this month.')
    type(await box(), '')
    expect(await screen.findByText('Saved. There is no limit now.')).toBeTruthy()
    expect(writes(h).map((c) => c.body)).toEqual([{ monthly_usd: 1250 }, { monthly_usd: null }])
  })

  it('refuses what is no amount before asking, Escape brings the old number back, and so does a failed save', async () => {
    const h = await open({ 'PUT /api/limits': () => errorEnvelope(500, 'internal', 'disk I/O error') })
    type(await box(), 'ten')
    expect((await screen.findByRole('alert')).textContent).toMatch(/Write the dollars of a month, or leave it empty for no limit/)
    type(await box(), '0') // who writes 0 wants nothing spent: it must not become "no limit"
    expect((await screen.findByRole('alert')).textContent).toMatch(/Write the dollars of a month/)
    expect(writes(h)).toEqual([])
    fireEvent.keyDown(await box(), { key: 'Escape' })
    expect((await box()).value).toBe('50')
    type(await box(), '80')
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/could not be saved, so the old limit holds/))
    expect((await box()).value).toBe('50')
  })

  it('sends a limit once, also when the field is left after Enter, and has a way to no limit', async () => {
    let answer: (r: Response) => void = () => {}
    const h = await open({ 'PUT /api/limits': () => new Promise<Response>((r) => (answer = r)) })
    const el = await box()
    type(el, '80')
    fireEvent.blur(el)
    fireEvent.keyDown(el, { key: 'Enter' })
    expect(writes(h).map((c) => c.body)).toEqual([{ monthly_usd: 80 }])
    expect(el.disabled).toBe(false) // it keeps the focus while it saves
    answer(new Response(JSON.stringify(limits({ limit: 80 }))))
    fireEvent.click(await screen.findByRole('button', { name: 'No limit' }))
    await waitFor(() => expect(writes(h).map((c) => c.body)).toEqual([{ monthly_usd: 80 }, { monthly_usd: null }]))
  })

  it('Refresh reads the month and the numbers under it', async () => {
    const h = await open()
    await screen.findByRole('region', { name: 'Where it went' })
    const reads = (part: string): number => h.calls().filter((c) => c.url.startsWith(part)).length
    const before = [reads('/api/limits'), reads('/api/ops/usage')]
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(reads('/api/limits')).toBeGreaterThan(before[0]!))
    await waitFor(() => expect(reads('/api/ops/usage')).toBeGreaterThan(before[1]!))
  })

  it('reads the month again whenever the numbers under it are read again', async () => {
    let spent = 12.4
    const h = await open({ 'GET /api/limits': () => limits({ spent }) })
    await screen.findByRole('heading', { level: 1, name: '$12.40 of $50 this month.' })
    await screen.findByRole('region', { name: 'Where it went' })
    spent = 44
    act(() => h.emit('usage.recorded', {}))
    expect(await screen.findByRole('heading', { level: 1, name: '$44.00 of $50 this month.' }, { timeout: 3000 })).toBeTruthy()
  })

  it('says at which part of the plan new runs wait', async () => {
    const h = await open({ 'GET /api/limits': limits({}, { enabled: true }), 'PUT /api/limits': (init) => limits({}, { enabled: true, hold: JSON.parse(String(init.body)).guard_hold }) })
    const mark = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Percent of a plan window' })
    expect(mark.value).toBe('80')
    type(mark, '120')
    expect((await screen.findByRole('alert')).textContent).toBe('Write a whole number from 1 to 100.')
    type(mark, '50')
    expect(await screen.findByText('Saved. New runs wait at 50% of a plan window.')).toBeTruthy()
    expect(writes(h).map((c) => c.body)).toEqual([{ guard_hold: 0.5 }])
  })

  it('keeps some of the plan for you, and lets held work go on once', async () => {
    const held = limits({}, { enabled: true, level: 'hold', holding: true, line: 'The 5-hour window is 84% used' })
    const h = await open({ 'GET /api/limits': held, 'POST /api/limits/continue': limits({}, { enabled: true, level: 'hold', line: 'The 5-hour window is 84% used', top: { continued: true } }), 'PUT /api/limits': limits() })
    expect(await screen.findByText(/new runs wait\. You can let them go on below/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText('New runs go on until the plan starts again.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: 'Keep some of the plan for you' }))
    expect(await screen.findByText('Saved. Nothing waits for the plan.')).toBeTruthy()
    expect(writes(h)).toEqual([{ method: 'POST', url: '/api/limits/continue' }, { method: 'PUT', url: '/api/limits', body: { guard_enabled: false } }])
  })
})
