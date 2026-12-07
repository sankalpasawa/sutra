/** The up-front question about the Windows sandbox (D571), mounted by the app shell: `components/sandbox/SandboxPrompt.tsx`, against the live
 *  harness (exact `METHOD url` keys; a read or write outside the table fails the test). The words are asserted exactly, so are the calls.
 *
 *  Every "mutation:" line says what was broken to see the test go red. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootServed, routeFetch } from '../test/liveHarness'
import type { Handler, Harness, Json } from '../test/liveHarness'
import {
  RUNNING,
  SANDBOX_MAC,
  SANDBOX_WIN_BROKEN,
  SANDBOX_WIN_IMPOSSIBLE,
  SANDBOX_WIN_NEEDS_SETUP,
  SANDBOX_WIN_OFF,
  SANDBOX_WIN_READY,
  withSetup,
} from '../test/fixtures/sandbox'
import type { SandboxWire } from '../test/fixtures/sandbox'

const GET = 'GET /api/engine/sandbox'
const GET_FRESH = 'GET /api/engine/sandbox?fresh=1'
const POST_SETUP = 'POST /api/engine/sandbox/setup'
const PUT_PROMPT = 'PUT /api/engine/sandbox/prompt'
const TITLE = 'Set up the sandbox on this PC?'
const WHY = 'Sutra Pro runs real work in a sandbox so it cannot touch your other files or the network freely. Without it, real runs do not start.'
const WHAT = 'Setting it up adds a local sandbox user and its rules to this PC, once. Windows will ask for permission once.'

let net: Harness | null = null
let unboot: (() => void) | null = null

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  net?.restore()
  unboot?.()
  net = unboot = null
  vi.resetModules()
})

/** The shell's question on a fresh module graph (the "once per page load" flag starts clear), with a button in front of it that holds focus. */
async function mount(table: Record<string, Json | Handler>) {
  unboot = bootServed()
  net = routeFetch(table)
  vi.resetModules()
  const { SandboxPrompt } = await import('../components/sandbox/SandboxPrompt')
  const view = render(
    <>
      <button type="button">opener</button>
      <SandboxPrompt />
    </>,
  )
  const opener = screen.getByRole('button', { name: 'opener' })
  opener.focus()
  return { net: net, view, opener, SandboxPrompt }
}
const calls = (): string[] => (net as Harness).calls().map((c) => `${c.method} ${c.url}`)
const dialog = (): HTMLElement => screen.getByRole('dialog', { name: TITLE })
const none = (): void => expect(screen.queryByRole('dialog')).toBeNull()
/** The server's answers in turn: the last one repeats. */
const queue = (...bodies: SandboxWire[]): Handler => () => (bodies.length > 1 ? bodies.shift() : bodies[0]) as unknown as Json

describe('the question is asked in exactly one state', () => {
  // mutation: shouldAsk (api/sandbox.ts) `s.platform === 'win32' &&` -> `true &&`  (red: the macOS and Linux rows)
  // mutation: shouldAsk `s.state === 'needs_setup' &&` -> `true &&`  (red: ready, off, broken)
  // mutation: shouldAsk `s.setupPossible &&` -> `true &&`  (red: this PC does not allow it)
  // mutation: shouldAsk `s.prompt === 'ask' &&` -> `true &&`  (red: the answer kept by the server)
  // mutation: shouldAsk `s.setup.phase === 'idle'` -> `true`  (red: a setup that already runs)
  it.each([
    ['macOS, the sandbox on', SANDBOX_MAC],
    ['Linux, the sandbox on', { ...SANDBOX_MAC, platform: 'linux' }],
    ['Windows, ready', SANDBOX_WIN_READY],
    ['Windows, off on purpose (J2_SANDBOX=0)', SANDBOX_WIN_OFF],
    ['Windows, a PC that does not allow it', SANDBOX_WIN_IMPOSSIBLE],
    ['Windows, broken', SANDBOX_WIN_BROKEN],
    ['Windows, needs setup, the owner said Not now', { ...SANDBOX_WIN_NEEDS_SETUP, prompt: 'not_now' }],
    ['Windows, needs setup, a setup already runs', withSetup(SANDBOX_WIN_NEEDS_SETUP, 'running', RUNNING)],
    // the page decides for itself: an answer that says setup is possible does not make a question outside Windows, or outside needs_setup
    ['macOS, whatever the answer says about setup', { ...SANDBOX_WIN_NEEDS_SETUP, platform: 'darwin' }],
    ['Linux, whatever the answer says about setup', { ...SANDBOX_WIN_NEEDS_SETUP, platform: 'linux' }],
    ['Windows, ready, even if setup is said to be possible', { ...SANDBOX_WIN_READY, setup_possible: true }],
    ['Windows, off on purpose, even if setup is said to be possible', { ...SANDBOX_WIN_OFF, setup_possible: true }],
    ['Windows, broken, even if setup is said to be possible', { ...SANDBOX_WIN_BROKEN, setup_possible: true }],
  ])('%s: no dialog, one read, no write', async (_name, body) => {
    await mount({ [GET]: body as unknown as Json })
    await waitFor(() => expect(calls()).toEqual([GET]))
    await act(async () => undefined)
    none()
    expect(net?.unmatched()).toEqual([])
  })

  it('Windows, needs setup, setup possible, never answered: the dialog with its exact words and two buttons', async () => {
    await mount({ [GET]: SANDBOX_WIN_NEEDS_SETUP as unknown as Json })
    const box = await screen.findByRole('dialog', { name: TITLE })
    expect(box).toHaveAttribute('aria-modal', 'true')
    expect(within(box).getByRole('heading', { name: TITLE })).toBeInTheDocument()
    expect(within(box).getByText(WHY)).toBeInTheDocument()
    expect(within(box).getByText(WHAT)).toBeInTheDocument()
    expect(within(box).getAllByRole('button').map((b) => b.textContent || b.getAttribute('aria-label'))).toEqual(['Close', 'Yes, set it up', 'Not now'])
    expect(calls()).toEqual([GET])
  })

  // mutation: SandboxPrompt `if (!asked && info && shouldAsk(info))` -> `if (info && shouldAsk(info))` (red: asked twice in a session)
  it('is asked once per page load: a second mount in the same session stays quiet', async () => {
    const { SandboxPrompt } = await mount({ [GET]: SANDBOX_WIN_NEEDS_SETUP as unknown as Json, [PUT_PROMPT]: { ...SANDBOX_WIN_NEEDS_SETUP, prompt: 'not_now' } })
    await screen.findByRole('dialog', { name: TITLE })
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    cleanup()
    render(<SandboxPrompt />)
    await waitFor(() => expect(calls().filter((c) => c === GET)).toHaveLength(2))
    await act(async () => undefined)
    none()
  })
})

describe('Not now', () => {
  const table = { [GET]: SANDBOX_WIN_NEEDS_SETUP as unknown as Json, [PUT_PROMPT]: { ...SANDBOX_WIN_NEEDS_SETUP, prompt: 'not_now' } as unknown as Json }

  // mutation: SandboxPrompt `if (idle) void box.notNow()` -> `if (false)` (red: nothing is kept)
  it.each([
    ['the Not now button', async () => fireEvent.click(screen.getByRole('button', { name: 'Not now' }))],
    ['Escape', async () => fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' })],
    ['the close control', async () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
  ])('%s stores the answer through the exact route, once, and closes', async (_name, act_) => {
    await mount(table)
    await screen.findByRole('dialog', { name: TITLE })
    await act_()
    none()
    await waitFor(() => expect(calls()).toEqual([GET, PUT_PROMPT]))
    expect(net?.calls().find((c) => c.method === 'PUT')?.body).toEqual({ answer: 'not_now' })
    expect(calls().filter((c) => c.startsWith('POST'))).toEqual([])      // never the setup
  })

  // mutation: Dialog's `if (e.key === 'Escape')` -> `if (false)` (red: Escape does nothing)
  // mutation: Dialog's cleanup `opener.focus(...)` removed (red: focus is lost)
  it('moves focus into the dialog and gives it back to what had it', async () => {
    const { opener } = await mount(table)
    const box = await screen.findByRole('dialog', { name: TITLE })
    expect(box).toHaveFocus()
    fireEvent.keyDown(box, { key: 'Escape' })
    none()
    expect(opener).toHaveFocus()
  })

  // mutation: Dialog's `else if (!e.shiftKey && active === items[items.length - 1])` branch removed (red: Tab leaves the dialog)
  it('keeps Tab and Shift+Tab inside the dialog: past the last button it goes to the first, before the first to the last', async () => {
    await mount(table)
    const box = await screen.findByRole('dialog', { name: TITLE })
    const close = within(box).getByRole('button', { name: 'Close' })
    const notNow = within(box).getByRole('button', { name: 'Not now' })
    notNow.focus()
    expect(fireEvent.keyDown(notNow, { key: 'Tab' })).toBe(false) // handled: the browser's own move is cancelled
    expect(close).toHaveFocus()
    expect(fireEvent.keyDown(close, { key: 'Tab', shiftKey: true })).toBe(false)
    expect(notNow).toHaveFocus()
    const yes = within(box).getByRole('button', { name: 'Yes, set it up' })
    yes.focus()
    expect(fireEvent.keyDown(yes, { key: 'Tab' })).toBe(true) // in the middle the browser moves focus by itself
    box.focus()
    expect(fireEvent.keyDown(box, { key: 'Tab', shiftKey: true })).toBe(false) // from the box itself, backwards, goes to the last
    expect(notNow).toHaveFocus()
  })

  // mutation: Dialog's overlay gets an onMouseDown={onClose} (red: a click outside answers the question)
  it('a click on the dim area answers nothing', async () => {
    await mount(table)
    const box = await screen.findByRole('dialog', { name: TITLE })
    fireEvent.mouseDown(box.parentElement as HTMLElement)
    expect(screen.getByRole('dialog', { name: TITLE })).toBeInTheDocument()
    expect(calls()).toEqual([GET])
  })

  it('after a reload the stored answer keeps it away: the same server body with prompt not_now draws nothing', async () => {
    await mount(table)
    await screen.findByRole('dialog', { name: TITLE })
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(calls()).toEqual([GET, PUT_PROMPT]))
    cleanup()
    net?.restore()
    unboot?.()
    await mount({ [GET]: { ...SANDBOX_WIN_NEEDS_SETUP, prompt: 'not_now' } as unknown as Json })      // what the server now answers: a new page load
    await waitFor(() => expect(calls()).toEqual([GET]))
    await act(async () => undefined)
    none()
  })
})

describe('Yes, set it up', () => {
  /** A fake clock that still lets the testing library's own polling run (it advances with real time). */
  const clock = (): void => void vi.useFakeTimers({ shouldAdvanceTime: true })
  const tick = async (ms: number): Promise<void> => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  }

  // mutation: SandboxPrompt `onClick={() => void box.setup()}` -> `onClick={close}` (red: no POST)
  // mutation: startSandboxSetup (api/sandbox.ts) posts to SANDBOX_PATH (red: the exact route)
  it('is exactly one POST to the setup route, then the progress line in the server\'s words', async () => {
    clock()
    await mount({ [GET]: SANDBOX_WIN_NEEDS_SETUP as unknown as Json, [POST_SETUP]: withSetup(SANDBOX_WIN_NEEDS_SETUP, 'running', RUNNING) as unknown as Json })
    await screen.findByRole('dialog', { name: TITLE })
    fireEvent.click(screen.getByRole('button', { name: 'Yes, set it up' }))
    expect(await screen.findByText(RUNNING)).toBeInTheDocument()
    expect(calls()).toEqual([GET, POST_SETUP])
    expect(net?.calls()[1].body).toBeUndefined()
    expect(screen.queryByRole('button', { name: 'Yes, set it up' })).toBeNull()
    expect(screen.getByText('You can close this window; the setup goes on.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    none()
    expect(calls()).toEqual([GET, POST_SETUP])      // closing after a Yes is not a No: nothing is stored
  })

  // mutation: useSandbox's `if (!running) return undefined` -> `return undefined` first (red: nobody asks again while it runs)
  // mutation: SETUP_POLL_MS (hooks/useSandbox.ts) 2000 -> 60000 (red: the ending is not read in time)
  it.each([
    ['done', 0, 'The sandbox is set up. Windows asked for permission once and will not ask again.'],
    ['cancelled', 2, 'Setup was cancelled at the Windows prompt. Nothing was changed on this PC.'],
    ['blocked', 18, 'This PC does not allow it: the Secondary Logon service is turned off, and the sandbox needs it. A work or school PC often blocks this.'],
    ['failed', 1, 'Setup did not finish (exit 1): Error: disk full.'],
  ])('reads how it ended (%s) from the server and says it in plain words', async (phase, exit, sentence) => {
    clock()
    await mount({
      [GET]: queue(SANDBOX_WIN_NEEDS_SETUP, withSetup(SANDBOX_WIN_NEEDS_SETUP, phase === 'done' ? 'running' : 'running', RUNNING), withSetup(SANDBOX_WIN_NEEDS_SETUP, phase, sentence, exit)) as Handler,
      [POST_SETUP]: withSetup(SANDBOX_WIN_NEEDS_SETUP, 'running', RUNNING) as unknown as Json,
    })
    await screen.findByRole('dialog', { name: TITLE })
    fireEvent.click(screen.getByRole('button', { name: 'Yes, set it up' }))
    await screen.findByText(RUNNING)
    await tick(2000)
    expect(await screen.findByText(sentence)).toBeInTheDocument()
    expect(screen.queryByText(RUNNING)).toBeNull()
    expect(calls().filter((c) => c === POST_SETUP)).toHaveLength(1)
    expect(within(dialog()).getAllByRole('button').map((b) => b.textContent || b.getAttribute('aria-label'))).toEqual(['Close', 'Check again', 'Done'])
  })

  // mutation: useSandbox's `check` reads fetchSandbox(false) (red: the fresh query is gone)
  it('"Check again" asks srt-win again through the exact route', async () => {
    clock()
    const ready = withSetup(SANDBOX_WIN_READY, 'done', 'The sandbox is set up. Windows asked for permission once and will not ask again.', 0)
    await mount({
      [GET]: queue(SANDBOX_WIN_NEEDS_SETUP, withSetup(SANDBOX_WIN_NEEDS_SETUP, 'done', ready.setup.sentence, 0)) as Handler,
      [POST_SETUP]: withSetup(SANDBOX_WIN_NEEDS_SETUP, 'running', RUNNING) as unknown as Json,
      [GET_FRESH]: ready as unknown as Json,
    })
    await screen.findByRole('dialog', { name: TITLE })
    fireEvent.click(screen.getByRole('button', { name: 'Yes, set it up' }))
    await screen.findByText(RUNNING)
    await tick(2000)
    fireEvent.click(await screen.findByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(calls()).toContain(GET_FRESH))
    expect(calls().filter((c) => c === GET_FRESH)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    none()
  })

  it('a refused click says why in the server\'s own words and starts nothing more', async () => {
    await mount({
      [GET]: SANDBOX_WIN_NEEDS_SETUP as unknown as Json,
      [POST_SETUP]: () => new Response(JSON.stringify({ error: { code: 'setup_not_possible', message: 'This PC does not allow it.' } }), { status: 409, headers: { 'Content-Type': 'application/json' } }),
    })
    await screen.findByRole('dialog', { name: TITLE })
    fireEvent.click(screen.getByRole('button', { name: 'Yes, set it up' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This PC does not allow it.')
    expect(calls().filter((c) => c === POST_SETUP)).toHaveLength(1)
  })
})
