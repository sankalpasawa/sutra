/** Logs, Health: what needs a look stands first, with the way to put it right. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { DOCTOR_OK, opsInfo } from '../test/fixtures/atomLog'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { errorEnvelope } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { closeLogs, openLogs } from '../test/openLogs'
import css from '../styles/logs.css?raw'

afterEach(() => {
  vi.unstubAllGlobals()
  closeLogs()
})
const DOCTOR = 'GET /api/ops/doctor'
const AGAIN = 'GET /api/ops/doctor?refresh=1'
const check = (id: string, status: string, detail: string, fix = '') => ({ id, title: id, status, detail, fix })
const TROUBLE = { ...DOCTOR_OK, ok: false, summary: { ok: 1, warn: 1, fail: 1, skip: 0 }, checks: [check('claude', 'ok', '2.1.308 signed in'), check('env_file', 'warn', 'mode 644', 'run `chmod 600 .env`'), check('codex', 'fail', 'not signed in', 'run `codex login`')] }
const open = (over: RouteTable = {}, entry = '/logs?tab=health'): Promise<Harness> => openLogs(settingsRoutes(over), { entry })
const h1 = (): string | null => screen.getByRole('heading', { level: 1 }).textContent

it('shows a failure before a warning, how to put each right, then what works', async () => {
  const h = await open({ [DOCTOR]: TROUBLE })
  await waitFor(() => expect(h1()).toBe('Two things to put right. The rest works.'))
  const names = screen.getAllByRole('heading', { level: 2 }).map((x) => x.textContent)
  expect(names.slice(0, 2)).toEqual(['Codex does not work', 'File with the keys needs a look'])
  const codex = screen.getByRole('region', { name: 'Codex' })
  expect(within(codex).getByRole('link', { name: 'Set it up' }).getAttribute('href')).toBe('/settings?group=models&install=codex')
  expect(within(codex).queryByText('codex login')).toBeNull()
  fireEvent.click(within(codex).getByRole('button', { name: 'What the check says, word for word' }))
  expect(within(codex).getByText('codex login').tagName).toBe('CODE')
  expect(within(screen.getByRole('list', { name: 'The other checks' })).getByRole('listitem').textContent).toContain('Claude Codesigned in, version 2.1.308')
  expect(h.unmatched()).toEqual([])
})

const report = (...checks: ReturnType<typeof check>[]) => ({ ...DOCTOR_OK, checks })

it('says that all works only when every check was made', async () => {
  const offline = (id: string) => check(id, 'skip', 'not checked (offline)')
  await open({ [DOCTOR]: report(check('python', 'ok', '3.12.7'), check('gh', 'skip', 'not installed (optional: only the GitHub tool uses it)'), offline('claude'), offline('chrome')) })
  await waitFor(() => expect(h1()).toBe('2 of 4 checks passed, 2 were not made.'))
  const rows = within(screen.getByRole('list', { name: 'The other checks' })).getAllByRole('listitem')
  expect(rows.filter((r) => within(r).queryByRole('img', { name: 'works' }))).toHaveLength(1)
})

it('beside a problem, the checks that were not made are counted, never called good', async () => {
  await open({ [DOCTOR]: report(check('chrome', 'warn', 'not found'), check('python', 'ok', '3.12.7'), check('claude', 'skip', 'not checked (offline)')) })
  await waitFor(() => expect(h1()).toBe('One thing to look at.'))
  expect(screen.getByText(/Of the 3 checks 1 was not made\./)).toBeTruthy()
})

it('has the closed room, the working folder and the recurring work, each with the way to put it right', async () => {
  const [room, folder, clock] = [check('sandbox', 'fail', 'The sandbox needs its one-time setup. No builder can run commands', 'Set it up'), check('workdir', 'warn', 'the folder of Web Design cannot be used'), check('recurring', 'fail', 'the clock that starts it does not run')]
  await open({ [DOCTOR]: report(room, folder, clock) })
  const way = async (name: string) => within(await screen.findByRole('region', { name })).getByRole('link').getAttribute('href')
  expect(await way('Closed room')).toBe('/settings?group=engine')
  expect(await way('Working folder')).toBe('/settings?group=workdir')
  expect(await way('Recurring work')).toBe('/settings?group=recurring')
})

it('leads to the page of Chrome, and names the folder or file that is put right by hand', async () => {
  const info = { ...opsInfo(1, 1), data_dir: 'C:\\Data\\Sutra' }
  await open({
    'GET /api/ops/info': info,
    'GET /api/ops/backup': { last: { at: '2026-05-10T12:00:00Z', bytes: 1, restore: '& "C:\\app\\python.exe" -m sutra_app restore "copy-7.tar.gz"' } },
    [DOCTOR]: report(check('chrome', 'warn', 'not found'), check('database', 'fail', 'db.sqlite3 cannot be opened'), check('data_dir', 'fail', 'not writable'), check('env_file', 'warn', 'C:\\Data\\Sutra\\.env: readable by others')),
  })
  const card = async (name: string): Promise<HTMLElement> => screen.findByRole('region', { name })
  expect(within(await card('Chrome')).getByRole('link', { name: 'Get Chrome' }).getAttribute('href')).toBe('https://www.google.com/chrome/')
  expect((await card('Chrome')).textContent).toContain('Edge too, is not enough')
  const database = await card('Database')
  expect((await within(database).findByText('& "C:\\app\\python.exe" -m sutra_app restore "copy-7.tar.gz"')).tagName).toBe('CODE') // whole, as About gives it
  expect(within(database).getByRole('button', { name: 'Copy the command' })).toBeTruthy()
  expect(database.textContent).toMatch(/The last one is from 10 May( 2026)?, \d\d:\d\d/)
  expect(within(await card('Data folder')).getByText('C:\\Data\\Sutra')).toBeTruthy()
  expect(within(await card('File with the keys')).getByText('C:\\Data\\Sutra\\.env')).toBeTruthy()
})

it('says when there is no safe copy, and how many settings of Engine are yours, with the way there', async () => {
  const info = { ...opsInfo(1, 1), engine_settings: { source: 'data/engine.json', file: '/x/engine.json', file_exists: true, fields: ['workflow_templates'], env: [], problem: '' } }
  await open({ 'GET /api/ops/info': info, [DOCTOR]: report(check('database', 'fail', 'db.sqlite3 cannot be opened')) })
  expect(await screen.findByText('There is no safe copy yet.')).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: 'The numbers of the app' }))
  expect(screen.getByRole('link', { name: 'Open Engine' }).getAttribute('href')).toBe('/settings?group=engine')
  expect(document.body.textContent).toContain('1 changed by you.')
  expect(document.body.textContent).not.toMatch(/engine\.json|workflow_templates/)
})

it('an answer is never cut: the checks are in one column where two do not fit, and a long answer goes on in a second line', async () => {
  await open({ [DOCTOR]: report(check('workdir', 'ok', 'D:\\A long way\\to the folder can be used')) })
  const answer = await screen.findByText('D:\\A long way\\to the folder can be used')
  expect(answer).not.toHaveClass('k-ell')
  expect(css).toMatch(/\.hl-fine \{[^}]*grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 380px\), 1fr\)\)/)
})

it('checks again past the held answer, and keeps the last one when that fails', async () => {
  let down = false
  const h = await open({ [DOCTOR]: TROUBLE, [AGAIN]: () => (down ? errorEnvelope(500, 'internal', 'boom') : DOCTOR_OK) })
  await screen.findByRole('region', { name: 'Codex' })
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  await waitFor(() => expect(h1()).toBe('Everything works.'))
  expect(h.calls().map((c) => `${c.method} ${c.url}`)).toContain(AGAIN)
  down = true
  fireEvent.click(await screen.findByRole('button', { name: 'Check again' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/from before/)
  expect(h1()).toBe('Everything works.')
})

it('says that the checks cannot be read, never that all is well', async () => {
  await open({ [DOCTOR]: () => errorEnvelope(500, 'internal', 'boom'), [AGAIN]: DOCTOR_OK })
  await waitFor(() => expect(h1()).toBe('The checks could not be read.'))
  expect(screen.queryByRole('list', { name: 'The other checks' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(h1()).toBe('Everything works.'))
})

it('its old address opens it, and it shows the numbers of the app', async () => {
  await open({ 'GET /api/ops/info': { ...opsInfo(1234, 1234), port: 8330 } }, '/logs?tab=diagnostics')
  fireEvent.click(await screen.findByRole('button', { name: 'The numbers of the app' }))
  const numbers = screen.getByRole('region', { name: 'The numbers of the app' })
  expect(numbers.textContent).toContain('127.0.0.1:8330')
  expect(numbers.textContent).toContain('1,234')
})

describe('the file for someone who helps', () => {
  const FILE = 'GET /api/ops/diagnostics'
  it('is saved under the name of the server, and the page says where it is', async () => {
    const clicked: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.download)
    })
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => undefined
    await open({ [FILE]: () => new Response('zip', { status: 200, headers: { 'Content-Disposition': 'attachment; filename="sutra-diagnostics-1.zip"' } }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Make the file' }))
    expect(await screen.findByText(/sutra-diagnostics-1\.zip is in your downloads/)).toBeTruthy()
    expect(clicked).toEqual(['sutra-diagnostics-1.zip'])
    vi.restoreAllMocks()
  })
  it('says so when it could not be made, without the raw reason', async () => {
    await open({ [FILE]: () => errorEnvelope(500, 'internal', 'zipfile.LargeZipFile') })
    fireEvent.click(await screen.findByRole('button', { name: 'Make the file' }))
    expect(await screen.findByText(/The file could not be made/)).toBeTruthy()
    expect(document.body.textContent).not.toContain('zipfile')
  })
})
