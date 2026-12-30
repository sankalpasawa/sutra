/** Settings, Look and About. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { wireUpdateSetting } from '../test/fixtures/settings'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { errorEnvelope } from '../test/liveHarness'
import type { Call, Harness, RouteTable } from '../test/liveHarness'
import { closeSettings, openSettings } from '../test/openSettings'
import { installMemoryStorage } from '../test/memoryStorage'

const html = document.documentElement
let restore = (): void => undefined
beforeEach(() => {
  restore = installMemoryStorage().restore
})
afterEach(() => {
  closeSettings()
  restore()
  for (const a of ['data-theme', 'data-motion', 'data-text']) html.removeAttribute(a)
})
const writes = (h: Harness): Call[] => h.calls().filter((c) => c.method !== 'GET')

describe('Settings, Look', () => {
  const open = (): Promise<Harness> => openSettings(settingsRoutes(), '/settings?group=look')
  const pick = (name: string, value: string): void => void fireEvent.click(within(screen.getByRole('radiogroup', { name })).getByRole('radio', { name: value }))

  it('each pick holds at once, on this computer only', async () => {
    const h = await open()
    expect(within(screen.getByRole('radiogroup', { name: 'Light or dark' })).getByRole('radio', { name: 'Dark' })).toHaveProperty('checked', true)
    pick('Light or dark', 'Light')
    pick('Movement', 'None')
    pick('Size of the text', 'Large')
    expect(['data-theme', 'data-motion', 'data-text'].map((a) => html.getAttribute(a))).toEqual(['light', 'none', 'large'])
    expect(['sutra:theme', 'sutra:motion', 'sutra:text'].map((k) => localStorage.getItem(k))).toEqual(['light', 'none', 'large'])
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Light, and nothing moves.')
    pick('Size of the text', 'Normal')
    expect(html.getAttribute('data-text')).toBeNull()
    expect(writes(h)).toEqual([])
  })

  it('lets the movement follow the computer again after a pick', async () => {
    await open()
    const follow = (): HTMLInputElement => within(screen.getByRole('radiogroup', { name: 'Movement' })).getByRole('radio', { name: 'As the computer' })
    expect(follow().checked).toBe(true)
    pick('Movement', 'None')
    expect(follow().checked).toBe(false)
    pick('Movement', 'As the computer')
    expect(follow().checked).toBe(true)
    expect(html.getAttribute('data-motion')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Dark, and the faces move.')
  })

  it('keeps whether the sidebar is narrow beside a run', async () => {
    await open()
    const narrow = screen.getByRole('switch', { name: 'Narrow the sidebar while I watch a run' })
    expect(narrow).toHaveProperty('checked', true)
    fireEvent.click(narrow)
    expect(narrow).toHaveProperty('checked', false)
    expect(localStorage.getItem('sutra:narrow')).toBe('off')
  })
})

describe('Settings, About', () => {
  const open = (over: RouteTable = {}): Promise<Harness> => openSettings(settingsRoutes(over), '/settings?group=about')
  const h1 = (): string | null => screen.getByRole('heading', { level: 1 }).textContent
  const look = async (): Promise<void> => void fireEvent.click(await screen.findByRole('button', { name: 'Look now' }))
  const CHECK = 'POST /api/ops/update-check'

  it('says whether it is up to date, and looks only when you ask', async () => {
    const h = await open({ [CHECK]: { current: '0.9.0', latest: '1.0.0', newer: true, url: 'https://example.com/app', notes_url: 'https://example.com/new', how: 'Download it and open it.', said: 'Sutra Pro 1.0.0 is out.', error: null } })
    await waitFor(() => expect(h1()).toBe('Sutra Pro is up to date.'))
    expect(writes(h)).toEqual([])
    await look()
    await waitFor(() => expect(h1()).toBe('Sutra Pro 1.0.0 is out.'))
    expect(screen.getByRole('link', { name: 'Download it' }).getAttribute('href')).toBe('https://example.com/app')
    expect(screen.getByRole('link', { name: 'Read it' }).getAttribute('href')).toBe('https://example.com/new')
  })

  it('says that it fetches a new version too, or that this copy cannot, and always leads to what is new', async () => {
    await open()
    expect(await screen.findByText('It fetches a new version too, and asks before it restarts. A restart stops the teams at work, and you can let each one go on afterwards.')).toBeTruthy()
    expect(screen.getByText(/^(Today at |Yesterday, )\d\d:\d\d: nothing newer\.$/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Read it' }).getAttribute('href')).toBe('https://example.com/this-version')
    cleanup()
    closeSettings()
    await open({ 'GET /api/ops/update-setting': { ...wireUpdateSetting, install: { can: false, why: 'not signed' } } })
    expect(await screen.findByText('It tells you when there is one. This copy of the app cannot fetch it by itself.')).toBeTruthy()
  })

  it('says why a look brought nothing, and never that it is up to date', async () => {
    await open({ [CHECK]: { current: '0.9.0', latest: null, newer: false, said: '', error: 'GitHub could not be reached.' } })
    await look()
    expect(await screen.findByText('GitHub could not be reached.')).toBeTruthy()
    expect(h1()).not.toMatch(/up to date/)
  })

  it('switches the look by itself, and puts it back when that fails', async () => {
    const h = await open({ 'PUT /api/ops/update-setting': () => errorEnvelope(500, 'internal', 'boom') })
    const auto = await screen.findByRole('switch', { name: 'Look for new versions by itself' })
    fireEvent.click(auto)
    expect((await screen.findByRole('alert')).textContent).toMatch(/nothing changed/)
    expect(auto).toHaveProperty('checked', true)
    expect(writes(h).map((c) => c.body)).toEqual([{ auto: false }])
  })

  it('offers no look while the app runs offline, and no switch in a browser', async () => {
    await open({ 'GET /api/ops/update-setting': { ...wireUpdateSetting, offline: true } })
    expect(await screen.findByText('Keep a safe copy')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Look now' })).toBeNull()
    cleanup()
    closeSettings()
    await open({ 'GET /api/ops/update-setting': { ...wireUpdateSetting, desktop: false } })
    expect(await screen.findByRole('button', { name: 'Look now' })).toBeTruthy()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('makes a safe copy when you ask, and says when the last one was made', async () => {
    let last: { at: string; bytes: number; restore: string } | null = null
    const h = await open({ 'GET /api/ops/backup': () => new Response(JSON.stringify({ last }), { headers: { 'Content-Type': 'application/json' } }), 'POST /api/ops/backup': () => new Response(JSON.stringify({ last: (last = { at: new Date().toISOString(), bytes: 3_250_000, restore: 'sutra-pro restore "copy.tar.gz"' }) }), { headers: { 'Content-Type': 'application/json' } }) })
    expect(await screen.findByText(/There is none yet\./)).toBeTruthy()
    expect(screen.getByText(/The folders of your projects are not in it: copy them yourself\./)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'See the folders' }).getAttribute('href')).toBe('/settings?group=workdir')
    expect(screen.queryByText('Bring a copy back')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Make one' }))
    expect(await screen.findByText(/The last one is from today at \d\d:\d\d \(3\.\d MB\)\. The newest 7 are kept, in the folder backups/)).toBeTruthy()
    const copied = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: copied } })
    fireEvent.click(screen.getByRole('button', { name: 'Copy the command' }))
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy()
    expect(copied).toHaveBeenCalledWith('sutra-pro restore "copy.tar.gz"')
    vi.unstubAllGlobals()
    expect(writes(h).map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/ops/backup'])
  })

  it.each([
    [409, 'A copy is being made already.'],
    [500, 'The copy could not be made. Look at the free room on the disk, then try again.'],
  ])('says why no copy was made (%s)', async (status, why) => {
    await open({ 'POST /api/ops/backup': () => errorEnvelope(status, 'no', 'x') })
    fireEvent.click(await screen.findByRole('button', { name: 'Make one' }))
    expect((await screen.findByRole('alert')).textContent).toBe(why)
  })

  it('names no part of the engine by the word of its settings', async () => {
    await open()
    expect(await screen.findByText('Database')).toBeTruthy()
    for (const word of ['Connector', 'Engine']) expect(screen.queryAllByText(word).filter((e) => e.closest('dl, table, .k-kv'))).toEqual([])
  })
})
