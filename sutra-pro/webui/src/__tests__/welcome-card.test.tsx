/** The first launch: what is good to know, read from this computer, over Start. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Welcome } from '../screens/start/Welcome'
import type { Json } from '../test/liveHarness'
import { openPage } from '../test/startKit'
import type { Page } from '../test/startKit'

const READ = 'GET /api/ops/welcome'
const SEEN = 'POST /api/ops/welcome/seen'
const facts = (over: Record<string, Json> = {}): Json => ({
  models: [
    { name: 'claude', state: 'ready', why: '', fix: '' },
    { name: 'codex', state: 'not_ready', why: 'It is not signed in.', fix: '' },
  ],
  data: { dir: '~/.sutra-pro', db_bytes: 1048576, free_bytes: 5368709120, backup: '' },
  egress: { scrub: true, api_key_refused: true, only_your_cli: true, auto_update: { on: true, desktop: true } },
  autonomy: { budget: 200, usd_budget: 5, send_mode: 'dry-run', asks: true },
  ...over,
}) as Json
let p: Page
const open = async (answer: Json): Promise<HTMLElement> => {
  p = openPage(<Welcome />, { [READ]: answer, [SEEN]: { seen: true } })
  return screen.findByRole('dialog', { name: 'Welcome to Sutra Pro' })
}
afterEach(async () => {
  sessionStorage.clear()
  await act(async () => {})
  const stray = p.net.unmatched()
  cleanup()
  p.close()
  expect(stray).toEqual([])
})

it('says which model answers, where the files are, what leaves the computer and what is asked first', async () => {
  const box = await open({ seen: false, facts: facts() })
  expect(within(box).getByText('Claude answers')).toBeInTheDocument()
  expect(within(box).getByText('In ~/.sutra-pro. 5 GB are free.')).toBeInTheDocument()
  expect(box).toHaveTextContent('go to the model you chose. Keys and passwords are taken out of a message before it goes. A builder can open pages of the web. The app looks where new versions of it are published, and fetches them. Nothing about how you use it is sent to Sutra.')
  expect(box).not.toHaveTextContent('Nothing else')
  expect(within(box).getByText('To spend more than the budget, to send anything, and to use a folder of yours.')).toBeInTheDocument()
})

it('does not come into the words that somebody has begun to write, and comes the next time', async () => {
  const page = <><textarea aria-label="Your request" defaultValue="A page f" /><Welcome /></>
  let answer: (v: Response) => void = () => undefined
  p = openPage(page, { [READ]: () => new Promise<Response>((done) => (answer = done)) })
  screen.getByRole('textbox', { name: 'Your request' }).focus()
  await act(async () => answer(new Response(JSON.stringify({ seen: false, facts: facts() }), { status: 200 })))
  expect(p.net.calls().map((c) => c.url)).toEqual(['/api/ops/welcome'])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Your request' })).toHaveFocus()
  cleanup()
  p.close()
  await open({ seen: false, facts: facts() })
})

it('says nothing of new versions where the app does not look for them by itself', async () => {
  const box = await open({ seen: false, facts: facts({ egress: { auto_update: { on: true, desktop: false } } }) })
  expect(box).not.toHaveTextContent('new versions')
})

it('says so when no model can answer, and when the engine sends emails without asking', async () => {
  const box = await open({ seen: false, facts: facts({ models: [{ name: 'claude', state: 'not_ready', why: 'It is not installed.', fix: '' }], autonomy: { budget: 200, usd_budget: 5, send_mode: 'live', asks: true } }) })
  expect(within(box).getByText('Claude cannot answer yet')).toBeInTheDocument()
  expect(within(box).getByText('It is not installed.')).toBeInTheDocument()
  expect(within(box).getByText(/Emails go out without a question/)).toBeInTheDocument()
})

it('"Start" keeps it away for good; "Show this again next time" writes nothing', async () => {
  await open({ seen: false, facts: facts() })
  fireEvent.click(screen.getByRole('button', { name: 'Show this again next time' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(p.writes()).toEqual([])
  cleanup()
  p.close()
  p = openPage(<Welcome />, {}) // Start is opened again in the same window: it does not even ask
  await act(async () => {})
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  cleanup()
  p.close()
  sessionStorage.clear() // the app was closed and opened
  await open({ seen: false, facts: facts() })
  fireEvent.click(screen.getByRole('button', { name: 'Start' }))
  await waitFor(() => expect(p.writes().map(([c]) => c)).toEqual([SEEN]))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('does not come when it was seen', async () => {
  p = openPage(<Welcome />, { [READ]: { seen: true, facts: null } })
  await waitFor(() => expect(p.net.calls()).toHaveLength(1))
  await act(async () => {})
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
