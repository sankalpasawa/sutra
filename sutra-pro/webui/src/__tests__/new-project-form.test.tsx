/** The New project form, and the page of a project whose first request waits. Every write is compared whole. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { emptyBox } from '../lib/keptRequest'
import { errorEnvelope } from '../test/liveHarness'
import type { RouteTable } from '../test/liveHarness'
import { CSV_B64, addFiles, csv, here, inBox, openPage, say, words } from '../test/startKit'
import type { Page } from '../test/startKit'

let p: Page
const open = async (over: RouteTable = {}, at: Parameters<typeof openPage>[2] = '/new'): Promise<void> => {
  p = openPage(<NewProjectScreen />, over, at)
  await screen.findByRole('button', { name: '$20 budget' })
}
const team = (id: string, name: string, folder = `~/Documents/Sutra Pro/${name}`, access = 'edit') => ({ team: { id, name }, folder, access })
const name = (): HTMLElement => screen.getByRole('textbox', { name: 'Name' })
const call = (text: string): void => void fireEvent.change(name(), { target: { value: text } })
const button = (label: string): HTMLElement => screen.getByRole('button', { name: label })
const place = (label: RegExp): void => void fireEvent.click(screen.getByRole('radio', { name: label }))
const useFolder = (path: string): void => {
  place(/A folder I already have/)
  fireEvent.change(screen.getByRole('textbox', { name: 'The full path of the folder' }), { target: { value: path } })
  fireEvent.click(button('Use it'))
}
/** A refusal that names the field it is about. */
const refusedAt = (field: string, message: string): Response => new Response(JSON.stringify({ error: { code: 'no', message, details: { field } } }), { status: 422, headers: { 'Content-Type': 'application/json' } })
const desktop = (chooseFolder: () => Promise<string | null>): void => void ((window as unknown as { sutraDesktop: unknown }).sutraDesktop = { chooseFolder })

beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => {})
  const stray = p.net.unmatched()
  cleanup()
  p.close()
  delete (window as unknown as { sutraDesktop?: unknown }).sutraDesktop
  emptyBox('menu')
  expect(stray).toEqual([])
})

describe('the name', () => {
  it('is all it needs: the cursor is there, Create waits for it, and Enter makes the project without starting anything', async () => {
    await open({ 'POST /api/teams': team('menu', 'Summer menu') })
    expect(name()).toHaveFocus()
    expect(button('Create')).toBeDisabled()
    fireEvent.keyDown(name(), { key: 'Enter' })
    expect(p.writes()).toEqual([])
    call('Summer menu')
    expect(screen.getByRole('radio', { name: /A new folder.*Documents.Sutra Pro.Summer menu/ })).toBeChecked()
    fireEvent.keyDown(name(), { key: 'Enter' })
    await waitFor(() => expect(here()).toBe('/team/menu'))
    expect(p.writes()).toEqual([['POST /api/teams', { name: 'Summer menu' }]])
  })

  it('that is refused says so at the name, and gets the cursor', async () => {
    await open({ 'POST /api/teams': () => refusedAt('name', 'A project called Menu already exists') })
    call('Menu')
    fireEvent.click(button('Create'))
    expect(await screen.findByRole('alert')).toHaveTextContent('A project called Menu already exists')
    expect(name()).toHaveAttribute('aria-invalid', 'true')
    expect(name()).toHaveFocus()
    call('Menu 2')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('the folder', () => {
  it('of your own is written in a browser, may be read or changed, and gives the project its name', async () => {
    await open({ 'POST /api/teams': team('menu', 'cafe-site', '/Users/me/cafe-site', 'read') })
    useFolder('/Users/me/cafe-site')
    expect(name()).toHaveValue('cafe-site')
    fireEvent.click(screen.getByRole('radio', { name: 'Only read' }))
    fireEvent.click(button('Create'))
    await waitFor(() => expect(here()).toBe('/team/menu'))
    expect(p.writes()).toEqual([['POST /api/teams', { name: 'cafe-site', folder: '/Users/me/cafe-site', access: 'read' }]])
  })

  it('that was not named yet holds Create back; a new folder instead drops it', async () => {
    await open({ 'POST /api/teams': team('menu', 'Menu') })
    call('Menu')
    place(/A folder I already have/)
    expect(button('Create')).toBeDisabled()
    useFolder('/Users/me/cafe-site')
    expect(button('Create')).toBeEnabled()
    place(/A new folder/)
    fireEvent.click(button('Create'))
    await waitFor(() => expect(p.writes()).toEqual([['POST /api/teams', { name: 'Menu' }]]))
  })

  it('comes from the dialog of the desktop app, and closing the dialog changes nothing', async () => {
    let answer: string | null = '/Users/me/cafe-site'
    desktop(() => Promise.resolve(answer))
    await open()
    place(/A folder I already have/)
    expect(await screen.findByRole('radio', { name: /Users.me.cafe-site/ })).toBeChecked()
    answer = null
    fireEvent.click(button('Another folder'))
    await act(async () => {})
    expect(screen.getByRole('radio', { name: /Users.me.cafe-site/ })).toBeChecked()
  })

  it('that was dropped on Start arrives in the address', async () => {
    await open({}, '/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site&files=24')
    expect(name()).toHaveValue('cafe-site')
    expect(screen.getByText('/Users/me/cafe-site, 24 files')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Read and change' })).toBeChecked()
  })

  it('that is refused says why at the folder', async () => {
    await open({ 'POST /api/teams': () => refusedAt('folder', 'That folder does not exist') })
    useFolder('/nowhere')
    fireEvent.click(button('Create'))
    expect(await screen.findByRole('alert')).toHaveTextContent('That folder does not exist')
  })
})

describe('the first request', () => {
  it('starts with its files, its dollars and its section, and the page of the project opens', async () => {
    await open({ 'POST /api/teams': team('menu', 'Menu'), 'POST /api/teams/menu/files': { id: 'f1' }, 'POST /api/say?dept=menu': { ok: true } })
    call('Menu')
    say('A summer menu')
    addFiles(csv())
    fireEvent.click(button('$20 budget'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Your own amount in dollars' }), { target: { value: '7.50' } })
    fireEvent.click(button('Options'))
    fireEvent.change(await screen.findByRole('combobox', { name: 'Section' }), { target: { value: 'sec_hr0001' } })
    fireEvent.keyDown(words(), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(here()).toBe('/team/menu'))
    expect(p.writes().filter(([c]) => c.startsWith('POST'))).toEqual([
      ['POST /api/teams', { name: 'Menu' }],
      ['POST /api/teams/menu/files', { name: 'prices.csv', content_b64: CSV_B64 }],
      ['POST /api/say?dept=menu', { text: 'A summer menu', start: true, usd_budget: 7.5 }],
    ])
    expect(JSON.stringify(p.writes().find(([c]) => c === 'PUT /api/sections')?.[1])).toContain('"menu"')
  })

  it('is offered the budget that its words state', async () => {
    await open()
    say('A summer menu, with a budget of $8')
    fireEvent.click(button('You wrote $8. Use it as the limit?'))
    expect(button('$8 budget')).toBeInTheDocument()
  })

  it('may stay empty while the options are kept for later', async () => {
    await open({ 'POST /api/teams': team('menu', 'Menu'), 'POST /api/output?dept=menu': { output: 'report' } })
    call('Menu')
    fireEvent.click(button('Options'))
    await waitFor(() => expect(screen.getByRole('option', { name: 'Report' })).toBeInTheDocument())
    fireEvent.change(screen.getByRole('combobox', { name: 'What to make' }), { target: { value: 'report' } })
    fireEvent.click(button('Create'))
    await waitFor(() => expect(here()).toBe('/team/menu'))
    expect(p.writes()).toEqual([['POST /api/teams', { name: 'Menu' }], ['POST /api/output?dept=menu', { type: 'report' }]])
  })
})

describe('a request that waits', () => {
  const missing = 'The project is made. One file is missing.'
  const held = async (files: RouteTable[string]): Promise<void> => {
    await open({ 'POST /api/teams': team('menu', 'Menu'), 'POST /api/teams/menu/files': files, 'POST /api/say?dept=menu': { ok: true } })
    call('Menu')
    say('A summer menu')
    addFiles(csv())
    fireEvent.click(button('Create and start'))
    await screen.findByRole('heading', { level: 1, name: missing })
  }
  const down = (): Response => errorEnvelope(500, 'internal', 'The disk is full.')
  const sent = (): boolean => p.writes().some(([c]) => c === 'POST /api/say?dept=menu')

  it('says which file and why, and goes by itself when the file arrives', async () => {
    let full = true
    await held(() => (full ? down() : new Response('{"id":"f1"}', { headers: { 'Content-Type': 'application/json' } })))
    expect(screen.getByText('The disk is full.')).toBeInTheDocument()
    expect(sent()).toBe(false)
    full = false
    fireEvent.click(button('Try again'))
    await waitFor(() => expect(here()).toBe('/team/menu'))
    expect(sent()).toBe(true)
  })

  it('starts without the file when you say so', async () => {
    await held(down)
    fireEvent.click(button('Start without this file'))
    await waitFor(() => expect(here()).toBe('/team/menu'))
    expect(p.writes().filter(([c]) => c === 'POST /api/say?dept=menu')).toEqual([['POST /api/say?dept=menu', { text: 'A summer menu', start: true }]])
  })

  it('goes along to the page of the project, words and file', async () => {
    await held(down)
    fireEvent.click(button('Open the project'))
    expect(here()).toBe('/team/menu')
    expect(sent()).toBe(false)
    expect(inBox('menu')).toEqual({ text: 'A summer menu', files: ['prices.csv'] })
  })

  it('that was refused says why in plain words', async () => {
    await open({ 'POST /api/teams': team('menu', 'Menu'), 'POST /api/say?dept=menu': () => errorEnvelope(409, 'busy', 'menu is working') })
    call('Menu')
    say('A summer menu')
    fireEvent.click(button('Create and start'))
    expect(await screen.findByText('Menu is at work, or waits for your answer. A new request can begin when that is over.')).toBeInTheDocument()
  })

  it('that was refused can be sent again, the same words to the same project', async () => {
    let no = true
    await open({ 'POST /api/teams': team('menu', 'Menu'), 'POST /api/say?dept=menu': () => (no ? errorEnvelope(422, 'no', 'x') : new Response('{}', { headers: { 'Content-Type': 'application/json' } })) })
    call('Menu')
    say('A summer menu')
    fireEvent.click(button('Create and start'))
    expect(await screen.findByRole('heading', { level: 1, name: 'The project is made. Your request did not reach the team.' })).toBeInTheDocument()
    expect(within(screen.getByRole('list')).getByText('Your request')).toBeInTheDocument()
    no = false
    fireEvent.click(button('Send it again'))
    await waitFor(() => expect(here()).toBe('/team/menu'))
    expect(p.writes().map(([c]) => c)).toEqual(['POST /api/teams', 'POST /api/say?dept=menu', 'POST /api/say?dept=menu'])
  })
})
