/** The frame of Settings and of the logs: the index at the left, the old addresses, and what a page says when its read fails. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { DOCTOR_OK } from '../test/fixtures/atomLog'
import { settingsRoutes } from '../test/fixtures/settingsRoutes'
import { errorEnvelope } from '../test/liveHarness'
import { closeSettings, openServed, openSettings } from '../test/openSettings'

afterEach(closeSettings)
const index = (): HTMLElement => screen.getByRole('navigation', { name: 'Settings and logs' })

describe('the index', () => {
  it('leads to every page, marks the open one, and says how many there are and that Health needs a look', async () => {
    const h = await openSettings(settingsRoutes({ 'GET /api/ops/doctor': { ...DOCTOR_OK, summary: { ok: 0, warn: 1, fail: 0, skip: 0 } } }), '/settings?group=notes')
    expect(within(index()).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '/settings?group=models', '/settings?group=usage', '/settings?group=workdir', '/settings?group=notices', '/settings?group=recurring', '/settings?group=notes', '/settings?group=engine', '/settings?group=look', '/settings?group=about',
      '/logs?tab=health', '/logs', '/settings/diagnostics',
    ])
    expect(within(index()).getByRole('link', { current: 'page' }).textContent).toMatch(/^Notes about you/)
    await waitFor(() => expect(within(index()).getByRole('link', { name: /^Recurring work/ }).textContent).toBe('Recurring work1'))
    expect(within(index()).getByRole('link', { name: /^Notes about you/ }).textContent).toBe('Notes about you3')
    expect(await within(index()).findByRole('img', { name: 'something to look at' })).toBeTruthy()
    expect(h.unmatched()).toEqual([])
  })

  it('leaves a number out when it cannot be read, and the page stays', async () => {
    await openSettings(settingsRoutes({ 'GET /api/recurring': () => errorEnvelope(500, 'internal', 'boom') }), '/settings?group=look')
    expect(await screen.findByRole('radiogroup', { name: 'Light or dark' })).toBeTruthy()
    expect(within(index()).getByRole('link', { name: /^Recurring work/ }).textContent).toBe('Recurring work')
  })
})

describe('the addresses', () => {
  it.each([
    ['/settings', 'Models'],
    ['/settings?group=nonsense', 'Models'],
    ['/settings?group=constructor', 'Models'],
    ['/settings?group=setup', 'Models'],
    ['/settings?group=connectors', 'Models'],
    ['/settings?group=limits', 'Usage and limits'],
    ['/settings?group=notifications', 'Notices'],
    ['/settings?group=appearance', 'Look'],
    ['/settings?group=workdir', 'Working folder'],
  ])('%s opens %s', async (entry, name) => {
    await openSettings(settingsRoutes(), entry)
    expect(within(index()).getByRole('link', { current: 'page' }).textContent?.startsWith(name)).toBe(true)
  })

  it('the old usage tab of the logs leads to Settings', async () => {
    const At = (): ReactElement => {
      const { pathname, search } = useLocation()
      return <output>{pathname + search}</output>
    }
    await openServed(
      settingsRoutes(),
      async () => {
        const { LogsScreen } = await import('../screens/LogsScreen')
        return (
          <Routes>
            <Route path="/logs" element={<LogsScreen />} />
            <Route path="*" element={<At />} />
          </Routes>
        )
      },
      '/logs?tab=usage',
    )
    expect(screen.getByRole('status').textContent).toBe('/settings?group=usage')
  })
})

describe('a read that fails', () => {
  const boom = () => errorEnvelope(500, 'internal', 'Traceback: sqlite3.OperationalError')
  it.each([
    ['notices', 'GET /api/ops/attention', 'The notices could not be read.'],
    ['notes', 'GET /api/notes', 'Your notes could not be read.'],
    ['recurring', 'GET /api/recurring', 'Recurring work could not be read.'],
    ['workdir', 'GET /api/connectors/workdir', 'The working folder could not be read.'],
    ['engine', 'GET /api/engine/settings', 'The engine settings could not be read.'],
  ])('%s says so in plain words, and Try again reads it again', async (group, route, words) => {
    let down = true
    const good = settingsRoutes()[route]
    const h = await openSettings(settingsRoutes({ [route]: () => (down ? boom() : (good as object)) }), `/settings?group=${group}`)
    expect((await screen.findByRole('heading', { level: 1, name: words })).textContent).toBe(words)
    expect(document.body.textContent).not.toMatch(/Traceback|sqlite|500|api\//)
    down = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull())
    expect(screen.getByRole('heading', { level: 1 }).textContent).not.toBe(words)
    expect(h.unmatched()).toEqual([])
  })
})
