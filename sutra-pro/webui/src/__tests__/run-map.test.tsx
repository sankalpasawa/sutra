import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseRunMap } from '../api/runMap'
import { mapTeamState } from '../api/teamRun'
import { MapView } from '../screens/team/map/MapView'
import { buildNest } from '../screens/team/map/nest'
import { RunContext } from '../screens/team/RunContext'
import type { Run, RunView } from '../screens/team/RunContext'
import type { Kind } from '../screens/team/run/standing'

/** The Map tab of a run: what its words and buttons say and do. jsdom draws no WebGL, so the canvas is left out, or fails as it would there. */
const canvas = vi.hoisted(() => ({ fails: false }))
vi.mock('../three/nest/NestCanvas', () => ({
  default: () => {
    if (canvas.fails) throw new Error('no WebGL here')
    return null
  },
}))
vi.mock('../lib/theme', async (real) => ({ ...(await real<typeof import('../lib/theme')>()), useMotion: () => 'none' }))

const flow = (id: string, name: string, o: object = {}): object => ({ id, name, status: 'done', atoms: 'closed', checks: { passed: 2, run: 2 }, reads: [], files: [], given: [], ...o })
const MAP = {
  schema: 'map/1',
  nodes: [
    { id: 'fn:identity', kind: 'function', label: 'Identity', detail: 'last seen: read your request' },
    { id: 'work:charter', kind: 'work', label: 'Charter', file: 'charter.md' },
  ],
  workflows: [
    flow('W-1', 'Rates', { files: [{ path: 'out/rates.ts' }, { path: 'out/hours.ts' }] }),
    flow('W-2', 'Lists', { reads: ['W-1'], given: ['out/rates.ts'] }),
    flow('W-2.2', 'Seats', { status: 'registered', atoms: 'open', checks: { passed: 0, run: 0 } }),
    ...Array.from({ length: 10 }, (_, i) => flow(`W-${i + 3}`, `Part ${i + 3}`)),
  ],
  groups: [{ id: 'in:W-2', name: 'Booking', workflow: 'W-2', holds: ['W-2', 'W-2.2'] }],
}

const go = vi.fn(), setHeadline = vi.fn(), reload = vi.fn()
function Page({ raw = MAP, view: first = {}, error = '', state = {}, kind = 'ready' }: { raw?: object; view?: Partial<RunView>; error?: string; state?: object; kind?: Kind }): ReactElement {
  const [view, setView] = useState<RunView>({ tab: 'map', at: '', through: false, side: '', of: '', file: '', ...first })
  const map = error ? null : parseRunMap(raw), s = mapTeamState({ status: 'idle', saved: 'j2-1', ...state })
  const busy = new Set(s.live.map((l) => l.key))
  const run = {
    deptId: 'pay', name: 'Pay', state: s, chat: [], hands: new Map(), map, mapError: error, setHeadline, reload, view, standing: { kind },
    nest: map && buildNest(map, 'Pay', { busy, asks: new Set(), live: s.status === 'running' }),
    go: (to: Partial<RunView>) => {
      go(to)
      setView((v) => ({ ...v, ...to }))
    },
  } as unknown as Run
  return (
    <RunContext.Provider value={run}>
      <MapView />
      <input aria-label="elsewhere" />
    </RunContext.Provider>
  )
}
const open = async (props: Parameters<typeof Page>[0] = {}): Promise<void> => {
  render(<Page {...props} />)
  await act(async () => void (await Promise.resolve()))
}
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name })
const circle = (name: RegExp): HTMLElement => within(screen.getByRole('group', { name: /^The run as circles/ })).getByRole('button', { name })
const card = (name: string | RegExp): HTMLElement => screen.getByRole('region', { name })

beforeEach(() => {
  canvas.fails = false
  go.mockClear()
  setHeadline.mockClear()
  reload.mockClear()
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1024)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(593)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => window.setTimeout(() => act(() => f(performance.now())), 0))
  vi.stubGlobal('cancelAnimationFrame', (n: number) => window.clearTimeout(n))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the Map tab', () => {
  it('says so when the map cannot be read, and reads it again when asked', async () => {
    await open({ error: 'The engine did not answer.' })
    expect(screen.getByText('The map of this run could not be read')).toBeTruthy()
    expect(screen.getByText('The engine did not answer.')).toBeTruthy()
    fireEvent.click(button('Try again'))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('says how much is built, and has a button for every circle of the level', async () => {
    await open()
    expect(screen.getByRole('group', { name: 'The run as circles. You are in Pay: 12 of 13 workflows built' })).toBeTruthy()
    expect(circle(/^W1 Rates: done$/)).toBeTruthy()
    expect(circle(/^W2 Booking: 1 of 2 done$/)).toBeTruthy()
  })

  it('the card lists eight parts and the rest on request; a row steps in', async () => {
    await open()
    const list = card(/^Pay, part by part/)
    expect(within(list).getAllByRole('listitem')).toHaveLength(9)
    fireEvent.click(within(list).getByRole('button', { name: 'and 4 more' }))
    expect(within(list).getAllByRole('listitem')).toHaveLength(12)
    fireEvent.click(within(list).getByRole('button', { name: /Booking/ }))
    expect(go).toHaveBeenLastCalledWith({ at: 'in:W-2', through: false })
    expect(card(/^W2 Booking, part by part/)).toBeTruthy()
  })

  it('with the keys the focus goes from a row to the title of what it opened, and back to the row; a press with the mouse leaves it alone', async () => {
    await open()
    const row = (): HTMLElement => within(card(/^Pay, part by part/)).getByRole('button', { name: /Booking/ })
    row().focus()
    fireEvent.click(row(), { detail: 0 })
    const title = within(card(/^W2 Booking, part by part/)).getByText('Booking').closest('b')!
    expect(title).toHaveFocus()
    fireEvent.keyDown(title, { key: 'Escape' })
    expect(row()).toHaveFocus()
    row().blur()
    fireEvent.click(row(), { detail: 1 })
    expect(card(/^W2 Booking, part by part/)).toBeTruthy()
    expect(document.body).toHaveFocus()
  })

  it('Enter on a circle steps in, Escape steps out, also from elsewhere on the page but not from a text field', async () => {
    await open()
    fireEvent.click(circle(/^W2 Booking/), { detail: 0 })
    expect(go).toHaveBeenLastCalledWith({ at: 'in:W-2', through: false })
    await waitFor(() => expect(document.activeElement).toBe(circle(/^W2 Lists/)))
    fireEvent.click(circle(/^W2.2 Seats/), { detail: 0 })
    expect(go).toHaveBeenLastCalledWith({ at: 'W-2.2', through: false })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(go).toHaveBeenLastCalledWith({ at: 'in:W-2', through: false })
    const calls = go.mock.calls.length
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'elsewhere' }), { key: 'Escape' })
    expect(go).toHaveBeenCalledTimes(calls)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(go).toHaveBeenLastCalledWith({ at: '', through: false })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(go).toHaveBeenCalledTimes(calls + 1)
  })

  /** jsdom has no fingers: an event with the fields that the page reads. */
  const pointer = (type: string, x: number, y: number, { buttons = 1, ...finger }: { buttons?: number; pointerId?: number; pointerType?: string }): void => {
    const e = Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons }), { pointerId: 1, pointerType: 'mouse', ...finger })
    fireEvent(screen.getByRole('group', { name: /^The run as circles/ }), e)
  }
  const at = (name: RegExp): number[] => (circle(name).style.transform.match(/-?[\d.]+/g) ?? []).slice(0, 2).map(Number)
  const settled = (): Promise<void> => act(async () => void (await new Promise((r) => setTimeout(r, 40))))

  it('two fingers make the picture larger and smaller, and the second one moves nothing by itself', async () => {
    await open()
    const apart = (): number => Math.abs(at(/^W1 Rates/)[1]! - at(/^W4 Part 4/)[1]!), one = { pointerId: 1, pointerType: 'touch' }, two = { pointerId: 2, pointerType: 'touch' }
    const before = apart(), place = at(/^W1 Rates/)
    pointer('pointerdown', 300, 250, one)
    pointer('pointerdown', 500, 250, two)
    pointer('pointermove', 500, 250, two)
    await settled()
    expect(at(/^W1 Rates/)).toEqual(place)
    pointer('pointermove', 260, 250, one)
    pointer('pointermove', 540, 250, two)
    await settled()
    expect(apart() / before).toBeCloseTo(1.4, 1)
    pointer('pointerup', 540, 250, two)
    pointer('pointermove', 360, 250, one)
    pointer('pointerup', 360, 250, one)
    await settled()
    expect(apart() / before).toBeCloseTo(1.4, 1)
    expect(go).not.toHaveBeenCalled()
  })

  it('a pull whose button was let go outside of the picture has ended', async () => {
    await open()
    const place = at(/^W1 Rates/)
    pointer('pointerdown', 300, 250, {})
    pointer('pointermove', 380, 330, { buttons: 0 })
    await settled()
    expect(at(/^W1 Rates/)).toEqual(place)
  })

  it('the arrow keys go from circle to circle', async () => {
    await open()
    const first = circle(/^W1 Rates/)
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    expect(document.activeElement).not.toBe(first)
    expect((document.activeElement as HTMLElement).dataset.circle).toBeTruthy()
  })

  it('the trail leads out to any circle around', async () => {
    await open({ view: { at: 'W-2' } })
    const trail = screen.getByRole('navigation', { name: 'Step out' })
    expect(within(trail).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Step out to Pay', 'Step out to Booking'])
    fireEvent.click(within(trail).getByRole('button', { name: 'Step out to Pay' }))
    expect(go).toHaveBeenLastCalledWith({ at: '', through: false })
  })

  it('the files of a circle: the headline says what it made, a file is pressed, then opened, and Close puts all back', async () => {
    await open({ view: { at: 'W-1', through: true } })
    expect(setHeadline).toHaveBeenLastCalledWith({ h1: 'Rates made 2 files.', sub: '1 other workflow reads them.' })
    fireEvent.click(button('rates.ts'))
    expect(setHeadline).toHaveBeenLastCalledWith({ h1: 'Rates made 2 files.', sub: '1 other workflow reads rates.ts.' })
    fireEvent.click(button('rates.ts'))
    expect(go).toHaveBeenLastCalledWith({ tab: 'files', file: 'out/rates.ts' })
    fireEvent.click(button('Close'))
    expect(go).toHaveBeenLastCalledWith({ through: false })
    expect(setHeadline).toHaveBeenLastCalledWith(null)
  })

  it('along a line to the next circle, and back', async () => {
    await open({ view: { at: 'W-1', through: true } })
    fireEvent.click(button(/W2 Lists/))
    expect(go).toHaveBeenLastCalledWith({ at: 'W-2', through: true })
    fireEvent.click(button('Back to Rates'))
    expect(go).toHaveBeenLastCalledWith({ at: 'W-1', through: true })
  })

  it('Escape closes the files first, then steps out', async () => {
    await open({ view: { at: 'W-1', through: true } })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(go).toHaveBeenLastCalledWith({ through: false })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(go).toHaveBeenLastCalledWith({ at: '', through: false })
  })

  it('you, the functions and the Charter lead to the chat, the agent and the file', async () => {
    await open()
    fireEvent.click(button(/^You: the chat/))
    expect(go).toHaveBeenLastCalledWith({ side: 'chat', of: '' })
    fireEvent.click(button(/^Chief of Staff: last seen/))
    expect(go).toHaveBeenLastCalledWith({ side: 'agent', of: 'identity' })
    fireEvent.click(button(/^The Charter/))
    expect(go).toHaveBeenLastCalledWith({ tab: 'files', file: 'charter.md' })
  })

  it('without WebGL a list says and does the same', async () => {
    canvas.fails = true
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await open()
    fireEvent.click(screen.getAllByRole('button', { name: /W2 Booking/ })[0]!)
    expect(go).toHaveBeenLastCalledWith({ at: 'in:W-2', through: false })
    expect(screen.getAllByRole('button', { name: /W2.2 Seats/ })[0]!.textContent).toContain('not started')
    fireEvent.click(button('2 files'))
    expect(go).toHaveBeenLastCalledWith({ at: 'W-1', through: true })
    const far = card('Rates made 2 files. 1 other workflow reads them.')
    expect(within(far).getByRole('button', { name: /W2 Lists/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'On the whole map' })).toBeNull()
    fireEvent.click(button('Close'))
    expect(go).toHaveBeenLastCalledWith({ through: false })
  })

  it('in a narrow window the card is one line that unfolds', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640)
    await open()
    const list = card(/^Pay, part by part/), line = within(list).getByRole('button', { name: /Pay/ })
    expect(line.getAttribute('aria-expanded')).toBe('false')
    expect(within(list).queryByRole('list')).toBeNull()
    fireEvent.click(line)
    expect(within(list).getAllByRole('listitem')).toHaveLength(9)
  })

  it('a run that ended before a workflow was planned says so', async () => {
    await open({ raw: { ...MAP, workflows: [], groups: [] } })
    expect(within(card('Pay')).getByText('It ended before a workflow was planned.')).toBeTruthy()
  })

  it.each([
    ['asks', 'No workflow yet'],
    ['stopped', 'It ended before a workflow was planned.'],
  ] as const)('before the plan, a run of now that %s says: %s', async (kind, words) => {
    await open({ raw: { ...MAP, workflows: [], groups: [] }, state: { status: 'waiting', saved: '' }, kind })
    expect(within(card('Pay')).getByText(words)).toBeTruthy()
  })

  it('while the work is planned the Planner’s card stands beside the circles', async () => {
    const raw = { ...MAP, workflows: [flow('W-1', 'Rates', { status: 'registered', atoms: 'open', checks: { passed: 0, run: 0 } })], groups: [] }
    await open({ raw, state: { status: 'running', saved: '', step: 3, live: { adaptation: { call: 1, since: 0, step: 3, tool: 'Splitting W1', tools: 1 } } } })
    expect(within(card('The Planner')).getByText('Now: Splitting W1')).toBeTruthy()
    fireEvent.click(within(card('The Planner')).getByRole('button', { name: 'What it did so far' }))
    expect(go).toHaveBeenLastCalledWith({ side: 'agent', of: 'adaptation' })
  })
})
