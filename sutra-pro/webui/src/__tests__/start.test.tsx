/** Start: one box, a project for it, and the request on its way. Every write is compared whole. */
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NewProjectScreen } from '../screens/NewProjectScreen'
import { StartScreen } from '../screens/StartScreen'
import { emptyBox } from '../lib/keptRequest'
import { errorEnvelope } from '../test/liveHarness'
import { dept } from '../test/sidebarKit'
import type { RouteTable } from '../test/liveHarness'
import { CSV_B64, SETUP, addFiles, csv, engine, here, inBox, openPage, say, sendButton, words } from '../test/startKit'
import type { Page } from '../test/startKit'

let p: Page
const open = async (over: RouteTable = {}, at: Parameters<typeof openPage>[2] = '/'): Promise<void> => {
  p = openPage(<StartScreen />, over, at)
  await screen.findByRole('button', { name: '$20 budget' })
}
const made = (id: string, name: string): RouteTable => ({ 'POST /api/teams': { team: { id, name }, folder: `~/Documents/Sutra Pro/${name}`, access: 'edit' }, [`POST /api/say?dept=${id}`]: { ok: true } })
async function pick(name: string): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'New project' }))
  fireEvent.click(within(screen.getByRole('menu', { name: 'Which project' })).getByRole('menuitemradio', { name: new RegExp(name) }))
}

beforeEach(() => localStorage.clear())
afterEach(async () => {
  await act(async () => {})
  const stray = p.net.unmatched()
  cleanup()
  p.close()
  emptyBox('menu')
  expect(stray).toEqual([])
})

describe('the box', () => {
  it('waits for words: Send is off, the cursor is in it, and nothing is written by looking', async () => {
    await open()
    expect(screen.getByRole('heading', { level: 1, name: 'What should we make next?' })).toBeInTheDocument()
    expect(words()).toHaveFocus()
    expect(sendButton()).toBeDisabled()
    say('   ')
    expect(sendButton()).toBeDisabled()
    say('A menu')
    expect(sendButton()).toBeEnabled()
    expect(p.writes()).toEqual([])
  })

  it('takes the words that another page gave it', async () => {
    await open({}, { pathname: '/', state: { say: 'a booking page' } })
    expect(words()).toHaveValue('a booking page')
  })

  it('keeps what stands in it while other pages are looked at; New project has it too, and it is empty once the request is sent', async () => {
    function Pages(): JSX.Element {
      const [at, go] = useState('start')
      return (
        <>
          <button onClick={() => go('start')}>see Start</button>
          <button onClick={() => go('new')}>see New project</button>
          <button onClick={() => go('')}>see another page</button>
          {at === 'start' && <StartScreen />}
          {at === 'new' && <NewProjectScreen />}
        </>
      )
    }
    const see = (page: string): void => void fireEvent.click(screen.getByRole('button', { name: `see ${page}` }))
    const allThere = async (): Promise<void> => {
      expect(await screen.findByRole('button', { name: '$60 budget' })).toBeInTheDocument()
      expect(words()).toHaveValue('Make a summer menu')
      expect(screen.getByRole('list', { name: 'Files that go with it' })).toHaveTextContent('prices.csv')
    }
    p = openPage(<Pages />, { ...made('menu', 'Summer menu'), 'POST /api/teams/menu/files': { id: 'f1' } })
    fireEvent.click(await screen.findByRole('button', { name: '$20 budget' }))
    fireEvent.click(screen.getByRole('radio', { name: '$60' }))
    say('Make a summer menu')
    addFiles(csv())
    see('New project')
    await allThere()
    see('another page')
    see('Start')
    await allThere()
    fireEvent.click(sendButton())
    await waitFor(() => expect(here()).toBe('/team/menu'))
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('button', { name: '$20 budget' })).toBeInTheDocument()
    expect(words()).toHaveValue('')
    expect(screen.queryByRole('list', { name: 'Files that go with it' })).not.toBeInTheDocument()
  })

  it('takes what another page gave along once: on the way back the box is as it was left', async () => {
    p = openPage(<StartScreen />, {}, { pathname: '/', search: '?section=sec_hr0001', state: { say: 'a booking page' } })
    await waitFor(() => expect(words()).toHaveValue('a booking page'))
    expect(here()).toBe('/')
  })

  it('has its words and its cursor again when the window of a gate is closed', async () => {
    await open({ [SETUP]: { ready: false, providers: {} }, 'GET /api/connectors/setup?refresh=true': { ready: false, providers: {} } })
    say('Make a summer menu')
    fireEvent.click(sendButton())
    const gate = await screen.findByRole('dialog')
    fireEvent.click(within(gate).getByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(words()).toHaveFocus())
    expect(words()).toHaveValue('Make a summer menu')
    expect(sendButton()).toBeEnabled()
    expect(p.writes()).toEqual([])
  })

  it('says beside each file that cannot go why, and in one line what the team can read; a file chosen twice stands there once', async () => {
    await open()
    const list = (): Array<string | null> => within(screen.getByRole('list', { name: 'Files that go with it' })).getAllByRole('listitem').map((l) => l.textContent)
    const prices = csv()
    addFiles(prices, new File(['x'], 'plan.xlsx'), new File([], 'empty.md'))
    addFiles(prices, new File(['<svg/>'], 'logo.svg'))
    expect(list()).toEqual(['prices.csv3 bytes', 'plan.xlsxsave it as CSV or PDF', 'empty.mdempty', 'logo.svg6 bytes'])
    expect(screen.getByRole('alert')).toHaveTextContent('The 2 files in red are not taken along. The team can read images, PDFs, Word and text files.')
    fireEvent.click(screen.getByRole('button', { name: 'Take plan.xlsx out' }))
    expect(screen.getByRole('alert').textContent).toBe('The file in red is not taken along.') // its kind is not the reason
    fireEvent.click(screen.getByRole('button', { name: 'Take empty.md out' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(list()).toHaveLength(2)
  })

  it('with many files shows the first few and one line for the rest, those that cannot go first; all of them come, and go, with one press', async () => {
    await open()
    const list = (): Array<string | null> => within(screen.getByRole('list', { name: 'Files that go with it' })).getAllByRole('listitem').map((l) => l.textContent)
    addFiles(...Array.from({ length: 7 }, (_, i) => csv(`f${i}.csv`)))
    expect(list()).toHaveLength(7) // one more is no line of its own
    addFiles(...Array.from({ length: 12 }, (_, i) => csv(`g${i}.csv`)), new File(['x'], 'plan.xlsx'))
    expect(list()).toEqual(['plan.xlsxsave it as CSV or PDF', ...[0, 1, 2, 3, 4].map((i) => `f${i}.csv3 bytes`)])
    const more = screen.getByRole('button', { name: 'and 14 more, 42 bytes' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(more)
    expect(list()).toHaveLength(20)
    fireEvent.click(screen.getByRole('button', { name: 'Take g3.csv out' }))
    expect(list()).not.toContain('g3.csv3 bytes')
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }))
    expect(list()).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: 'Take all out' }))
    expect(screen.queryByRole('list', { name: 'Files that go with it' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(words()).toHaveFocus()
  })
})

describe('a request without a project', () => {
  it('makes one, named from the request, gives it the files, sends it, and opens its page', async () => {
    await open({ ...made('menu', 'Summer menu'), 'POST /api/teams/menu/files': { id: 'f1' } })
    say('Make a summer menu')
    addFiles(csv())
    fireEvent.click(sendButton())
    await waitFor(() => expect(here()).toBe('/team/menu'))
    expect(p.writes()).toEqual([
      ['POST /api/teams', { name: 'Summer menu' }],
      ['POST /api/teams/menu/files', { name: 'prices.csv', content_b64: CSV_B64 }],
      ['POST /api/say?dept=menu', { text: 'Make a summer menu', start: true }],
    ])
  })

  it('that is too long makes nothing: it says how long it is and what to do, and goes when it is shorter', async () => {
    await open(made('menu', 'Summer menu'))
    say('x'.repeat(111800))
    expect(words().value).toHaveLength(111800) // nothing is cut in silence
    expect(screen.getByRole('alert').textContent).toBe('Your request has 111,800 letters. 100,000 fit. Put the long part into a file.')
    expect(sendButton()).toBeDisabled()
    fireEvent.keyDown(words(), { key: 'Enter', ctrlKey: true })
    await act(async () => {})
    expect(p.writes()).toEqual([])
    say('Make a summer menu')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(sendButton())
    await waitFor(() => expect(here()).toBe('/team/menu'))
  })

  it('goes out with Ctrl Enter; a plain Enter is a new line', async () => {
    await open(made('menu', 'Summer menu'))
    say('Make a summer menu')
    fireEvent.keyDown(words(), { key: 'Enter' })
    expect(p.writes()).toEqual([])
    fireEvent.keyDown(words(), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(here()).toBe('/team/menu'))
  })

  it('is sent once, however often the button is pressed', async () => {
    await open(made('menu', 'Summer menu'))
    say('Make a summer menu')
    fireEvent.click(sendButton())
    fireEvent.click(sendButton())
    fireEvent.keyDown(words(), { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(here()).toBe('/team/menu'))
    expect(p.writes()).toHaveLength(2)
  })

  it('stays in the box with the reason when the project cannot be made', async () => {
    await open({ 'POST /api/teams': () => errorEnvelope(422, 'invalid', 'There is a project with this name.') })
    say('Make a summer menu')
    fireEvent.click(sendButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('There is a project with this name.')
    expect(words()).toHaveValue('Make a summer menu')
    expect(sendButton()).toBeEnabled()
  })

  it('waits on its own page when a file did not arrive', async () => {
    await open({ ...made('menu', 'Summer menu'), 'POST /api/teams/menu/files': () => errorEnvelope(500, 'internal', 'The disk is full.') })
    say('Make a summer menu')
    addFiles(csv())
    fireEvent.click(sendButton())
    expect(await screen.findByRole('heading', { level: 1, name: 'The project is made. One file is missing.' })).toBeInTheDocument()
    expect(p.writes().map(([call]) => call)).not.toContain('POST /api/say?dept=menu')
    // "New" on this page: the next request. This one waits in the box of its project
    fireEvent.click(screen.getByRole('link', { name: 'New' }))
    await waitFor(() => expect(words()).toHaveValue(''))
    expect(inBox('menu')).toEqual({ text: 'Make a summer menu', files: ['prices.csv'] })
  })

  /** Start, and a way off it and back while a request is on its way. */
  function Leave(): JSX.Element {
    const [on, set] = useState(true)
    return (
      <>
        <button onClick={() => set(!on)}>{on ? 'leave' : 'come back'}</button>
        {on && <StartScreen />}
      </>
    )
  }
  const go = (way: 'leave' | 'come back'): void => void fireEvent.click(screen.getByRole('button', { name: way }))

  it('is on its way when the owner leaves and comes back: it is not sent twice, and then the box is empty', async () => {
    let answer = (): void => undefined
    p = openPage(<Leave />, { ...made('menu', 'Summer menu'), 'POST /api/teams': () => new Promise<Response>((done) => (answer = () => done(new Response(JSON.stringify({ team: { id: 'menu', name: 'Summer menu' }, folder: '~/x', access: 'edit' }), { headers: { 'Content-Type': 'application/json' } })))) })
    say('Make a summer menu')
    fireEvent.click(sendButton())
    await waitFor(() => expect(p.writes()).toHaveLength(1))
    go('leave')
    go('come back')
    expect(words()).toHaveValue('Make a summer menu')
    expect(sendButton()).toBeDisabled()
    await act(async () => answer())
    await waitFor(() => expect(words()).toHaveValue(''))
    expect(p.writes().map(([call]) => call)).toEqual(['POST /api/teams', 'POST /api/say?dept=menu'])
    expect(here()).toBe('/') // whoever has gone on is not taken away from where they are
  })

  it('that did not reach the team after the owner left waits in its project, and Start says so', async () => {
    let refuse = (): void => undefined
    p = openPage(<Leave />, { ...made('menu', 'Summer menu'), 'POST /api/teams/menu/files': () => new Promise<Response>((done) => (refuse = () => done(errorEnvelope(500, 'internal', 'The disk is full.')))) })
    say('Make a summer menu')
    addFiles(csv())
    fireEvent.click(sendButton())
    await waitFor(() => expect(p.writes()).toHaveLength(2))
    go('leave')
    await act(async () => refuse())
    await waitFor(() => expect(inBox('menu')).toEqual({ text: 'Make a summer menu', files: ['prices.csv'] }))
    go('come back')
    expect(await screen.findByRole('alert')).toHaveTextContent('Summer menu is made, but your request did not reach the team. It waits in the project.')
    expect(words()).toHaveValue('')
  })
})

describe('a request to a project of yours', () => {
  it('takes its files along and goes there, with the dollars that were chosen', async () => {
    await open({ 'POST /api/teams/p1/attachments': { id: 'at1', name: 'prices.csv' }, 'POST /api/say?dept=p1': { ok: true } })
    await pick('Landing page')
    fireEvent.click(await screen.findByRole('button', { name: '$20 budget' }))
    fireEvent.click(screen.getByRole('radio', { name: '$60' }))
    say('Add a price list')
    addFiles(csv())
    fireEvent.click(sendButton())
    await waitFor(() => expect(here()).toBe('/team/p1'))
    const [upload, send] = p.writes()
    expect(upload[1]).toEqual({ name: 'prices.csv', content_b64: CSV_B64 })
    expect(send).toEqual(['POST /api/say?dept=p1', { text: 'Add a price list', start: true, usd_budget: 60, files: [{ id: 'at1', name: 'prices.csv' }] }])
  })

  it('goes with the budget that its words state, once the offer of it is pressed', async () => {
    await open({ 'POST /api/say?dept=p1': { ok: true } })
    await pick('Landing page')
    say('Add a price list. Budget: keep it within $8.')
    fireEvent.click(await screen.findByRole('button', { name: 'You wrote $8. Use it as the limit?' }))
    fireEvent.click(sendButton())
    await waitFor(() => expect(p.writes()).toEqual([['POST /api/say?dept=p1', { text: 'Add a price list. Budget: keep it within $8.', start: true, usd_budget: 8 }]]))
  })

  it.each([
    [409, 'Landing page is at work, or waits for your answer. A new request can begin when that is over.'],
    [403, 'This project was deleted.'],
    [429, 'Too many requests at once. Wait a minute.'], // the words of the server
  ])('refused with %s it stays in the box and says why', async (status, why) => {
    await open({ 'POST /api/say?dept=p1': () => errorEnvelope(status, 'no', 'Too many requests at once. Wait a minute.') })
    await pick('Landing page')
    say('Add a price list')
    fireEvent.click(sendButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(why)
    expect(words()).toHaveValue('Add a price list')
    expect(here()).toBe('/')
  })

  // the list of the teams outlives a test, and one at work is asked whether it is quiet: so that one comes first
  it.each([
    ['is at work', 'running'],
    ['waits for your answer', 'waiting_on_you'],
  ])('that %s cannot begin another one: Send is off, the page says why, and the words stay', async (why, now) => {
    await open({ 'GET /api/departments': [dept('p1', 'Landing page', now)], 'GET /api/state?dept=p1&since=1000000000': { status: 'running' } })
    say('Add a price list')
    expect(sendButton()).toBeEnabled()
    await pick('Landing page')
    expect(await screen.findByText(`Landing page ${why}. A new request can begin when that is over.`)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open it' })).toHaveAttribute('href', '/team/p1')
    expect(sendButton()).toBeDisabled()
    expect(words()).toHaveValue('Add a price list')
    expect(p.writes()).toEqual([])
  })

  it('takes ten files along, the eleventh says so, and one that the server refuses says why', async () => {
    await open({ 'POST /api/teams/p1/attachments': ({ body }) => ((JSON.parse(String(body)) as { name: string }).name === 'f0.csv' ? errorEnvelope(415, 'unsupported', 'f0.csv: only images, PDFs, Word and text files can be attached.') : { id: 'at', name: 'x' }) })
    addFiles(...Array.from({ length: 11 }, (_, i) => csv(`f${i}.csv`)))
    expect(screen.queryByText('only 10 go along')).not.toBeInTheDocument() // a new project takes them all
    await pick('Landing page')
    expect(screen.getByText('only 10 go along')).toBeInTheDocument()
    say('Add these')
    fireEvent.click(sendButton())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('f0.csv did not arrive. f0.csv: only images, PDFs, Word and text files can be attached.'))
    expect(p.writes()).toHaveLength(1)
  })

  it('a refusal that was read is gone on the next visit; the words are not', async () => {
    function Pages(): JSX.Element {
      const [on, set] = useState(true)
      return (
        <>
          <button onClick={() => set(!on)}>turn</button>
          {on && <StartScreen />}
        </>
      )
    }
    p = openPage(<Pages />, { 'POST /api/say?dept=p1': () => errorEnvelope(409, 'busy', 'x') })
    await pick('Landing page')
    say('Add a price list')
    fireEvent.click(sendButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Landing page is at work')
    fireEvent.click(screen.getByRole('button', { name: 'turn' }))
    fireEvent.click(screen.getByRole('button', { name: 'turn' }))
    expect(words()).toHaveValue('Add a price list')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('which project', () => {
  it('says how many more have the word that was typed', async () => {
    await open({ 'GET /api/departments': Array.from({ length: 80 }, (_, i) => dept(`q${i}`, `Shop ${i}`)) })
    fireEvent.click(await screen.findByRole('button', { name: 'New project' }))
    const menu = screen.getByRole('menu', { name: 'Which project' })
    fireEvent.change(within(menu).getByRole('searchbox', { name: 'Find a project' }), { target: { value: 'shop' } })
    await waitFor(() => expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(8))
    expect(within(menu).getByText('72 more: type one more word.')).toBeInTheDocument()
  })

  it('finds one by name, walks the list with the arrows, and gives the focus back on Escape', async () => {
    await open()
    const chip = await screen.findByRole('button', { name: 'New project' })
    fireEvent.click(chip)
    const menu = screen.getByRole('menu', { name: 'Which project' })
    const box = within(menu).getByRole('searchbox', { name: 'Find a project' })
    fireEvent.change(box, { target: { value: 'inbox' } })
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(1)
    box.focus()
    fireEvent.keyDown(box, { key: 'ArrowDown' })
    expect(within(menu).getByRole('menuitemradio', { name: /Inbox agent/ })).toHaveFocus()
    fireEvent.change(box, { target: { value: 'nothing like it' } })
    expect(within(menu).getByText('No project has this in its name.')).toBeInTheDocument()
    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(chip).toHaveFocus()
  })

  it.each([
    ['one of its projects', 'inbox', /Inbox agent/, null],
    ['one of several teams', 'website', /Website refresh/, '/project/prj_0a1b2c3d4e5f'],
  ])('Enter takes the first one that is found, and it is marked: %s', async (_, typed, name, opened) => {
    await open({ 'GET /api/engine/settings?dept=p2': engine(), 'GET /api/projects': [{ id: 'prj_0a1b2c3d4e5f', title: 'Website refresh', status: 'running', paused: false }] })
    fireEvent.click(await screen.findByRole('button', { name: 'New project' }))
    const menu = screen.getByRole('menu', { name: 'Which project' }), box = within(menu).getByRole('searchbox', { name: 'Find a project' })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(menu).toBeInTheDocument() // nothing is typed, so nothing is taken
    fireEvent.change(box, { target: { value: typed } })
    expect((await within(menu).findByText(name)).closest('button')).toHaveClass('pp-first')
    fireEvent.keyDown(box, { key: 'Enter' })
    if (opened) expect(here()).toBe(opened)
    else expect(await screen.findByRole('button', { name: 'Inbox agent' })).toBeInTheDocument()
  })

  it('counts a project of several teams once, offers none of its teams, and opens its own page for what you want of it', async () => {
    const parts = ['Words', 'Look'].map((name) => ({ ...dept(name.toLowerCase(), name), project_id: 'prj_0a1b2c3d4e5f' }))
    await open({ 'GET /api/departments': [...Array.from({ length: 6 }, (_, i) => dept(`q${i}`, `Shop ${i}`)), ...parts], 'GET /api/projects': [{ id: 'prj_0a1b2c3d4e5f', title: 'Website refresh', status: 'running', paused: false }] })
    fireEvent.click(await screen.findByRole('button', { name: 'New project' }))
    const menu = screen.getByRole('menu', { name: 'Which project' })
    expect(await within(menu).findByRole('menuitem', { name: 'All 7 projects' })).toBeInTheDocument()
    expect(within(menu).queryByRole('menuitemradio', { name: /Words|Look/ })).toBeNull()
    fireEvent.change(within(menu).getByRole('searchbox', { name: 'Find a project' }), { target: { value: 'website' } })
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Website refresh.*several teams/ }))
    expect(here()).toBe('/project/prj_0a1b2c3d4e5f')
  })

  it('shows those opened lately first, and opens the form for a name or a folder with the words so far', async () => {
    localStorage.setItem('sutra:start-recent', '["p2","gone"]')
    await open()
    say('a booking page')
    fireEvent.click(await screen.findByRole('button', { name: 'New project' }))
    const rows = within(screen.getByRole('menu')).getAllByRole('menuitemradio').map((r) => r.querySelector('.k-gr')!.textContent)
    expect(rows.slice(1)).toEqual(['Inbox agent', 'Landing page'])
    fireEvent.click(screen.getByRole('menuitem', { name: /Name it, or use a folder you have/ }))
    expect(here()).toBe('/new')
  })
})

describe('the section', () => {
  it('of the address holds the project that is made', async () => {
    await open(made('menu', 'Summer menu'), '/?section=sec_hr0001')
    fireEvent.click(screen.getByRole('button', { name: 'Options' }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Section' })).toHaveValue('sec_hr0001'))
    say('Make a summer menu')
    fireEvent.click(sendButton())
    await waitFor(() => expect(here()).toBe('/team/menu'))
    const put = p.writes().find(([call]) => call === 'PUT /api/sections')?.[1] as { sections: Array<{ teams: string[] }> }
    expect(put.sections[0].teams).toContain('menu')
  })
})

describe('the options', () => {
  const options = (): void => void fireEvent.click(screen.getByRole('button', { name: 'Options' }))
  const make = (): HTMLSelectElement => screen.getByRole('combobox', { name: 'What to make' })

  it('are held while there is no project, and set on the one that is made before its request', async () => {
    await open({ ...made('menu', 'Summer menu'), 'POST /api/output?dept=menu': { output: 'website' }, 'POST /api/settings?dept=menu': { decide_for_me: true } })
    options()
    await waitFor(() => expect([...make().options].map((o) => o.textContent)).toEqual(['Let the team decide', 'Website', 'Report']))
    fireEvent.change(make(), { target: { value: 'website' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Decide for me' }))
    expect(p.writes()).toEqual([])
    say('Make a summer menu')
    fireEvent.click(sendButton())
    await waitFor(() => expect(here()).toBe('/team/menu'))
    expect(p.writes()).toEqual([
      ['POST /api/teams', { name: 'Summer menu' }],
      ['POST /api/output?dept=menu', { type: 'website' }],
      ['POST /api/settings?dept=menu', { decide_for_me: true }],
      ['POST /api/say?dept=menu', { text: 'Make a summer menu', start: true }],
    ])
  })

  it('of a project are its own: to pick one changes nothing in it', async () => {
    await open()
    options()
    await waitFor(() => expect(make().options).toHaveLength(3))
    fireEvent.change(make(), { target: { value: 'website' } })
    options()
    await pick('Landing page')
    options()
    await waitFor(() => expect(make()).toHaveValue('auto'))
    expect(p.writes()).toEqual([])
  })

  it('a choice for a project of yours is kept in it at once, and the request cannot overtake it', async () => {
    let answer: (() => void) | undefined
    await open({ 'POST /api/output?dept=p1': () => new Promise<Response>((done) => (answer = () => done(new Response('{"output":"website"}', { headers: { 'Content-Type': 'application/json' } })))), 'POST /api/say?dept=p1': { ok: true } })
    await pick('Landing page')
    options()
    await waitFor(() => expect(make().options).toHaveLength(3))
    fireEvent.change(make(), { target: { value: 'website' } })
    say('Add a price list')
    await waitFor(() => expect(answer).toBeDefined())
    expect(sendButton()).toBeDisabled()
    expect(words()).not.toHaveAttribute('readonly') // the words can still be changed
    fireEvent.keyDown(words(), { key: 'Enter', ctrlKey: true })
    await act(async () => {})
    expect(p.writes().map(([call]) => call)).toEqual(['POST /api/output?dept=p1'])
    await act(async () => answer?.())
    fireEvent.click(sendButton())
    await waitFor(() => expect(here()).toBe('/team/p1'))
  })

  it('says when a project has made something already, and shows what it really makes', async () => {
    let output = 'auto'
    await open({ 'GET /api/engine/settings?dept=p1': () => engine({}, output), 'POST /api/output?dept=p1': () => ((output = 'report'), errorEnvelope(409, 'started', 'The run has started.')) })
    await pick('Landing page')
    options()
    await waitFor(() => expect(make().options).toHaveLength(3))
    fireEvent.change(make(), { target: { value: 'website' } })
    expect(await screen.findByText(/This project has made something already/)).toBeInTheDocument()
    await waitFor(() => expect(make()).toHaveValue('report'))
  })

  it('Decide for me says what it is in two lines, and the rest when you ask', async () => {
    await open()
    options()
    const says = async (): Promise<HTMLElement> => (await screen.findByText(/^The team takes its own suggestion and goes on/)).closest('p')!
    expect(await says()).toHaveTextContent('More money, and anything that goes out, still come to you.')
    expect(await says()).not.toHaveTextContent('read your GitHub')
    fireEvent.click(screen.getByRole('button', { name: 'What else it decides' }))
    expect(await says()).toHaveTextContent('read your GitHub')
    fireEvent.click(screen.getByRole('button', { name: 'Less' }))
    expect(await says()).not.toHaveTextContent('read your GitHub')
  })

  it('Decide for me of a project is its own, and goes back when it was not kept', async () => {
    await open({ 'GET /api/engine/settings?dept=p1': engine({ decide_for_me: true }), 'POST /api/settings?dept=p1': () => errorEnvelope(500, 'internal', 'x') })
    await pick('Landing page')
    options()
    const decide = await screen.findByRole('switch', { name: 'Decide for me' })
    await waitFor(() => expect(decide).toBeChecked())
    fireEvent.click(decide)
    expect(await screen.findByText('That was not kept. Try again.')).toBeInTheDocument()
    expect(decide).toBeChecked()
  })
})
