/** The notices on the desktop and the number before the title of the window: they belong to the frame, so they work on every page. */
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { MIN_MS } from '../api/notify'
import { Notices } from '../components/shell/Notices'
import { routeFetch, type Harness } from '../test/liveHarness'
import { finished, question } from '../test/openAttention'

const told: Fake[] = []
class Fake {
  static permission = 'granted'
  onclick: (() => void) | null = null
  constructor(
    readonly title: string,
    readonly options: { body: string; tag: string },
  ) {
    told.push(this)
  }
  close(): void {}
}
const Where = () => <output>{useLocation().pathname + useLocation().search}</output>

let net: Harness
let needs: object[]
let heads: object[]
let prefs: object
let focused: boolean
const bodies = (): string[] => told.map((n) => n.options.body)
const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
/** News from the server is collected for a moment before a list is read again. */
const NEWS = 500
const mount = async (): Promise<void> => {
  render(
    <MemoryRouter initialEntries={['/work']}>
      <Notices />
      <Where />
    </MemoryRouter>,
  )
  await pass(10)
}
/** A second question comes. */
const ask = async (): Promise<void> => {
  needs = [question(), question({ message_id: 43, dept_name: 'Price check' })]
  net.emit('needs_you.changed', {})
  await pass(NEWS)
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 4, 12, 0) })
  vi.stubGlobal('Notification', Fake)
  told.length = 0
  needs = [question()]
  heads = []
  prefs = { quiet_hours: null, nudges_per_hour: 3 }
  focused = false
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused)
  document.title = 'Sutra Pro'
  net = routeFetch({ 'GET /api/needs-you': () => needs, 'GET /api/heads-up': () => heads, 'GET /api/ops/attention': () => prefs })
})
afterEach(() => {
  net.restore()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('a new question is told by itself on any page, once, and opens what it is about', async () => {
  await mount()
  await ask()
  await pass(MIN_MS - 1000)
  expect(bodies()).toEqual([]) // answered within seconds, it makes no noise
  await pass(3000)
  expect(bodies()).toEqual(['Price check has a question for you'])
  await pass(600_000)
  expect(told).toHaveLength(1)
  act(() => told[0]!.onclick?.())
  expect(screen.getByRole('status').textContent).toBe('/attention?open=q43')
  expect(net.unmatched()).toEqual([])
})

it('the title of the window has the number of the sidebar', async () => {
  await mount()
  expect(document.title).toBe('(1) Sutra Pro')
  await ask()
  expect(document.title).toBe('(2) Sutra Pro')
  needs = []
  net.emit('needs_you.changed', {})
  await pass(NEWS)
  expect(document.title).toBe('Sutra Pro')
})

it('in quiet hours it waits until they end, also with the window in front', async () => {
  prefs = { quiet_hours: { start: '11:00', end: '13:00' }, nudges_per_hour: 3 }
  focused = true
  await mount()
  await ask()
  await pass(30 * 60_000)
  focused = false
  await pass(29 * 60_000)
  expect(bodies()).toEqual([])
  await pass(2 * 60_000)
  expect(bodies()).toEqual(['Price check has a question for you'])
})

it('quiet hours that were set after the page was opened count', async () => {
  await mount()
  prefs = { quiet_hours: { start: '11:00', end: '13:00' }, nudges_per_hour: 3 }
  await ask()
  await pass(60_000)
  expect(bodies()).toEqual([])
})

it('two windows tell a question once, and none tells it when one of them is in front', async () => {
  await mount()
  await mount()
  await ask()
  await pass(60_000)
  expect(told).toHaveLength(1)

  // one window in front, one behind
  let call = 0
  vi.mocked(document.hasFocus).mockImplementation(() => call++ % 2 === 0)
  needs = [...needs, question({ message_id: 44, dept_name: 'Shop' })]
  net.emit('needs_you.changed', {})
  await pass(60_000)
  expect(told).toHaveLength(1)
})

it('finished work keeps to its number in an hour', async () => {
  prefs = { quiet_hours: null, nudges_per_hour: 1 }
  await mount()
  heads = [finished(1), finished(2)]
  net.emit('task.updated', {})
  await pass(NEWS)
  await pass(60_000)
  expect(bodies()).toEqual(['Team 1 finished'])
})
