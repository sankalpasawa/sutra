/** Settings, Working folder and Notices. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { wireAttention, wireWorkdir } from '../test/fixtures/settings'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { errorEnvelope } from '../test/liveHarness'
import type { Call, Harness, RouteTable } from '../test/liveHarness'
import { closeSettings, openSettings } from '../test/openSettings'

const desktop = window as unknown as { sutraDesktop?: unknown }
afterEach(() => {
  delete desktop.sutraDesktop
  vi.unstubAllGlobals()
  closeSettings()
})
const writes = (h: Harness): Call[] => h.calls().filter((c) => c.method !== 'GET')
const h1 = (): string | null => screen.getByRole('heading', { level: 1 }).textContent
const NONE = { path: null, usable: false, problem: null, access: 'edit', preview: null, instructions: null }

describe('Settings, Working folder', () => {
  const open = (over: RouteTable = {}): Promise<Harness> => openSettings(settingsRoutes(over), '/settings?group=workdir')
  const path = (): Promise<HTMLInputElement> => screen.findByRole('textbox', { name: 'Path of the folder' })

  it('says which folder it is, what is in it, and where each project works', async () => {
    const h = await open()
    await waitFor(() => expect(h1()).toBe('The teams work in ~/Documents/my-project.'))
    expect(within(screen.getByRole('list', { name: 'What is in the folder' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['docs', 'src', 'CLAUDE.md', 'README.md'])
    const folders = await screen.findByRole('table', { name: 'The folders of your projects' })
    expect(within(folders).getByRole('link', { name: 'Pulse' }).getAttribute('href')).toBe('/team/pulse')
    expect(within(folders).getByRole('link', { name: 'Pulse' }).title).toBe('Pulse')
    expect(folders.textContent).toContain('~/Sutra Projects/pulse')
    expect(h.unmatched()).toEqual([])
  })

  it('uses another folder, changes what the teams may do there, and uses none', async () => {
    const h = await open({ 'PUT /api/connectors/workdir': (init) => ({ ...wireWorkdir, ...JSON.parse(String(init.body)) }), 'DELETE /api/connectors/workdir': NONE })
    fireEvent.change(await path(), { target: { value: ' ~/Work/atlas ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }))
    await waitFor(() => expect(h1()).toBe('The teams work in ~/Work/atlas.'))
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'What the teams may do' })).getByRole('radio', { name: 'Only read' }))
    expect(await screen.findByText('Saved. The teams only read this folder.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Use none' }))
    await waitFor(() => expect(h1()).toBe('The teams see none of your files.'))
    expect(writes(h).map((c) => [c.method, c.body])).toEqual([['PUT', { path: '~/Work/atlas' }], ['PUT', { access: 'read' }], ['DELETE', undefined]])
  })

  it('changes what one team may do in its own folder, and says why it cannot while that team works', async () => {
    const h = await open({ 'PUT /api/teams/pulse/folder': (init) => JSON.parse(String(init.body)) })
    const may = (): Promise<HTMLSelectElement> => screen.findByRole('combobox', { name: 'What the team of Pulse may do' })
    fireEvent.change(await may(), { target: { value: 'read' } })
    expect(await screen.findByText('Saved. The team of Pulse only reads its folder.')).toBeTruthy()
    expect((await may()).value).toBe('read')
    expect(writes(h).map((c) => [c.url, c.body])).toEqual([['/api/teams/pulse/folder', { access: 'read' }]])
    cleanup()
    closeSettings()
    await open({ 'PUT /api/teams/pulse/folder': () => errorEnvelope(409, 'busy', 'Pulse is working. Change this when it is done.') })
    fireEvent.change(await may(), { target: { value: 'read' } })
    expect((await screen.findByRole('alert')).textContent).toBe('Pulse is working. You can change what its team may do when it is done.')
    expect((await may()).value).toBe('edit')
  })

  it('keeps a path that is being typed, and brings back the folder that "Use none" took away as it was', async () => {
    const read = { ...wireWorkdir, access: 'read' }
    const h = await open({ 'GET /api/connectors/workdir': read, 'PUT /api/connectors/workdir': (init) => ({ ...read, ...JSON.parse(String(init.body)) }), 'DELETE /api/connectors/workdir': NONE })
    fireEvent.change(await path(), { target: { value: '~/Work/at' } })
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'What the teams may do' })).getByRole('radio', { name: 'Read and change' }))
    expect(await screen.findByText('Saved. The teams may change files in this folder.')).toBeTruthy()
    expect((await path()).value).toBe('~/Work/at')
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'What the teams may do' })).getByRole('radio', { name: 'Only read' }))
    await screen.findByText('Saved. The teams only read this folder.')
    fireEvent.click(screen.getByRole('button', { name: 'Use none' }))
    await waitFor(() => expect(h1()).toBe('The teams see none of your files.'))
    expect((await path()).value).toBe('~/Documents/my-project')
    fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }))
    await waitFor(() => expect(h1()).toBe('The teams work in ~/Documents/my-project.'))
    expect(writes(h).at(-1)?.body).toEqual({ path: '~/Documents/my-project', access: 'read' })
  })

  it('writes the example of a path like this computer does', async () => {
    vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue('Win32')
    await open({ 'GET /api/connectors/workdir': NONE })
    expect((await path()).placeholder).toBe('D:\\Work\\my-project')
    vi.restoreAllMocks()
  })

  it('an empty box asks for a path and sends nothing', async () => {
    const h = await open()
    fireEvent.change(await path(), { target: { value: '   ' } })
    fireEvent.submit((await path()).closest('form') as HTMLFormElement)
    expect(await screen.findByText(/^Write the full path of the folder, for example /)).toBeTruthy()
    expect(writes(h)).toEqual([])
  })

  it('says why a folder is refused and keeps the old one', async () => {
    await open({ 'PUT /api/connectors/workdir': () => errorEnvelope(422, 'bad_folder', 'ENOENT /nope') })
    fireEvent.change(await path(), { target: { value: '/nope' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/That folder could not be used/)
    expect(document.body.textContent).not.toContain('ENOENT')
    expect(h1()).toBe('The teams work in ~/Documents/my-project.')
  })

  it('offers the folder window only in the desktop app, and a window that is closed changes nothing', async () => {
    let picked: string | null = null
    desktop.sutraDesktop = { chooseFolder: async () => picked }
    const h = await open({ 'PUT /api/connectors/workdir': (init) => ({ ...wireWorkdir, ...JSON.parse(String(init.body)) }) })
    const choose = await screen.findByRole('button', { name: 'Choose' })
    fireEvent.click(choose)
    await Promise.resolve()
    expect(writes(h)).toEqual([])
    picked = '~/Work/new'
    fireEvent.click(choose)
    await waitFor(() => expect(writes(h).map((c) => c.body)).toEqual([{ path: '~/Work/new' }]))
    cleanup()
    closeSettings()
    delete desktop.sutraDesktop
    await open()
    await path()
    expect(screen.queryByRole('button', { name: 'Choose' })).toBeNull()
  })
})

describe('Settings, Notices', () => {
  const open = (over: RouteTable = {}): Promise<Harness> => openSettings(settingsRoutes(over), '/settings?group=notices')
  const put = { 'PUT /api/ops/attention': (init: { body?: unknown }) => ({ ...wireAttention, ...JSON.parse(String(init.body)) }) } as RouteTable
  const box = (name: string): Promise<HTMLInputElement> => screen.findByRole('textbox', { name })
  const bar = (): HTMLElement => screen.getByRole('group', { name: 'Not saved yet' })

  it('keeps a change at the foot until you save it, then says that it holds', async () => {
    const h = await open(put)
    fireEvent.change(await box('Quiet until'), { target: { value: '07:00' } })
    expect(within(bar()).getByText('Quiet until 07:00 instead of 08:00')).toBeTruthy()
    expect(writes(h)).toEqual([])
    fireEvent.click(within(bar()).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved. It holds from now on.')).toBeTruthy()
    expect(writes(h).map((c) => c.body)).toEqual([{ quiet_hours: { start: '21:00', end: '07:00' }, nudges_per_hour: 3 }])
    expect(screen.queryByRole('group', { name: 'Not saved yet' })).toBeNull()
    expect(screen.getByText(/From 21:00 to 07:00 it is quiet/)).toBeTruthy()
  })

  it('Undo brings back what is stored, and a bad value is refused before sending', async () => {
    const h = await open(put)
    const cap = await box('Finished work, told in an hour')
    fireEvent.change(cap, { target: { value: '11' } })
    fireEvent.click(within(bar()).getByRole('button', { name: 'Save' }))
    expect((await screen.findByRole('alert')).textContent).toBe('How much finished work is told in an hour is a whole number from 0 to 10.')
    expect(cap.getAttribute('aria-invalid')).toBe('true')
    expect((await box('Quiet from')).getAttribute('aria-invalid')).toBeNull()
    fireEvent.click(within(bar()).getByRole('button', { name: 'Undo' }))
    expect(cap.value).toBe('3')
    expect(writes(h)).toEqual([])
  })

  it('keeps what is not saved while you look at another page', async () => {
    await open(put)
    fireEvent.change(await box('Quiet until'), { target: { value: '9' } })
    fireEvent.click(screen.getByRole('link', { name: 'Look' }))
    await screen.findByRole('radiogroup', { name: 'Light or dark' })
    fireEvent.click(screen.getByRole('link', { name: 'Notices' }))
    expect((await box('Quiet until')).value).toBe('9')
    fireEvent.click(within(bar()).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/From 21:00 to 09:00 it is quiet/)).toBeTruthy()
    expect((await box('Quiet until')).value).toBe('09:00')
  })

  it('a save that failed keeps what you wrote, and says that the old hours hold', async () => {
    await open({ 'PUT /api/ops/attention': () => errorEnvelope(500, 'internal', 'boom') })
    fireEvent.change(await box('Quiet from'), { target: { value: '22:00' } })
    fireEvent.click(within(bar()).getByRole('button', { name: 'Save' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/so the old hours hold/)
    expect((await box('Quiet from')).value).toBe('22:00')
  })

  it('asks this computer for leave, then shows an example', async () => {
    const shown: string[] = []
    class Fake {
      static permission = 'default'
      static requestPermission = async () => (Fake.permission = 'granted')
      constructor(title: string) {
        shown.push(title)
      }
    }
    vi.stubGlobal('Notification', Fake)
    await open()
    const one = await screen.findByRole('button', { name: 'Send me one' })
    expect((one as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Allow it' }))
    await waitFor(() => expect((one as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(one)
    expect(shown).toEqual(['Sutra'])
  })
})
