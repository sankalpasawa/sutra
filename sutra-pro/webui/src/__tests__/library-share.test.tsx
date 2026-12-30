import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { sharedOn, wireTemplateDetail } from '../test/fixtures/library'
import { errorEnvelope, jsonResponse } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { mountLibrary, teardownLibrary } from '../test/libraryKit'

/** Passing something on: what the window claims, what it shows of what goes, and what it says while it is sent and when no answer comes. Nothing here
 *  reaches a server. */
afterEach(teardownLibrary)

const NAME = 'Test Pulse · Research R-1'
const TEXT = '{"for": "a made-up studio"}'
const CHECK = { ok: true, kind: 'template', name: NAME, version: 3, digest: 'd1', already: null, files: [{ path: 'item.json', bytes: 90, text: '{"name": "x"}' }, { path: 'spec.json', bytes: 27, text: TEXT }], left_out: [], findings: [], refusal: '' }
const PR = 'https://github.com/example/library/pull/7'
const SENT = { ...CHECK, branch: 'share/x', pr: PR, note: '' }
const check = 'POST /api/shared-library/share/check?dept=web'
const send = 'POST /api/shared-library/share?dept=web'
const posts = (net: Harness): string[] => net.calls().filter((c) => c.method === 'POST').map((c) => c.url)

async function open(table: RouteTable): Promise<{ net: Harness; box: HTMLElement; pass: () => HTMLElement; unmount: () => void }> {
  const { net, unmount } = await mountLibrary(`/library?tab=templates&entry=${encodeURIComponent(NAME)}`, { [`GET /api/vault/template?entry=${encodeURIComponent(NAME)}`]: wireTemplateDetail(), ...table })
  const panel = await screen.findByRole('complementary', { name: 'Template' })
  const pass = (): HTMLElement => within(panel).getByRole('button', { name: 'Pass on' })
  await waitFor(pass)
  fireEvent.click(pass())
  return { net, box: await screen.findByRole('dialog', { name: `Pass on “${NAME}”` }), pass, unmount }
}
const button = (box: HTMLElement, name: string): HTMLElement | null => within(box).queryByRole('button', { name })
const press = async (box: HTMLElement): Promise<void> => void fireEvent.click(await within(box).findByRole('button', { name: 'Pass it on' }))
/** A send that is answered when the test says so. */
function held(): { route: () => Promise<Response>; answer: (r: Response) => Promise<void>; drop: () => Promise<void> } {
  let done: (r: Response) => void = () => {}
  let fail: (e: Error) => void = () => {}
  const gate = new Promise<Response>((yes, no) => {
    done = yes
    fail = no
  })
  gate.catch(() => undefined)
  return { route: () => gate, answer: (r) => act(async () => done(r)), drop: () => act(async () => fail(new TypeError('gone'))) }
}

describe('before it is sent', () => {
  it('says what the check looked for and what only a person can see, without a mark that all is well', async () => {
    const { box } = await open({ [check]: CHECK })
    const found = await within(box).findByRole('list', { name: 'What the check found' })
    expect(found).toHaveTextContent('No email address, phone number, key or home folder was found.')
    expect(found).toHaveTextContent('Names of people, customers and projects are not found by the check. Read it before you pass it on.')
    expect(found.querySelector('[data-state="done"]')).toBeNull()
  })

  it('shows the text of every file that goes, open from the start', async () => {
    const { box } = await open({ [check]: CHECK })
    const files = await within(box).findByRole('list', { name: 'What is sent' })
    expect(within(files).getAllByRole('listitem')).toHaveLength(2)
    expect(files).toHaveTextContent(TEXT)
    fireEvent.click(button(box, 'Hide what is sent')!)
    expect(within(box).queryByRole('list', { name: 'What is sent' })).toBeNull()
    expect(button(box, 'See what is sent')).toBeTruthy()
  })

  it('what the check found stops it: each finding once, no way to send, and a way to check again', async () => {
    let clean = false
    const bad = { ...CHECK, ok: false, files: [{ path: 'spec.json', bytes: 27, text: null }], refusal: 'spec.json, line 4: an email address', findings: [{ file: 'spec.json', line: 4, words: 'an email address' }] }
    const { box } = await open({ [check]: () => jsonResponse(clean ? CHECK : bad) })
    const found = await within(box).findByRole('list', { name: 'What the check found' })
    expect(within(found).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['an email addressspec.json, line 4', 'It cannot be passed on as it is.'])
    expect(button(box, 'Pass it on')).toBeNull()
    clean = true
    fireEvent.click(button(box, 'Check again')!)
    expect(await within(box).findByRole('button', { name: 'Pass it on' })).toBeEnabled()
  })

  it('a check that fails says that nothing was sent', async () => {
    const { net, box } = await open({ [check]: () => errorEnvelope(500, 'internal', 'x') })
    expect(await within(box).findByRole('alert')).toHaveTextContent('Nothing was sent.')
    expect(posts(net)).toEqual(['/api/shared-library/share/check?dept=web'])
  })
})

describe('sending', () => {
  it('only your press sends exactly what was shown, and you get the link', async () => {
    const { net, box } = await open({ [check]: CHECK, [send]: SENT })
    await press(box)
    expect(await within(box).findByRole('link', { name: PR })).toBeInTheDocument()
    const bodies = net.calls().filter((c) => c.method === 'POST').map((c) => c.body)
    expect(bodies).toEqual([{ kind: 'template', artifact: 'goal', section: 'work', slug: 'test-pulse-r1', version: 3 }, expect.objectContaining({ digest: 'd1' })])
  })

  it('a lost answer never says that nothing was sent', async () => {
    const wire = held()
    const { box } = await open({ [check]: CHECK, [send]: wire.route })
    await press(box)
    await wire.drop()
    const alert = await within(box).findByRole('alert')
    expect(alert).toHaveTextContent('It may have been sent. Look at your pull requests before you send it again.')
    expect(alert).not.toHaveTextContent('Nothing was sent')
  })

  it('a refusal of the server before anything went says that nothing was sent', async () => {
    const { box } = await open({ [check]: CHECK, [send]: () => errorEnvelope(400, 'bad', 'x') })
    await press(box)
    expect(await within(box).findByRole('alert')).toHaveTextContent('Nothing was sent.')
  })

  it('on its way there is no Cancel; closing the window says that it goes on, and then how it ended', async () => {
    const wire = held()
    const { net, box, pass } = await open({ [check]: CHECK, [send]: wire.route })
    await press(box)
    expect(button(box, 'Sending')).toBeDisabled()
    expect(button(box, 'Cancel')).toBeNull()
    fireEvent.click(button(box, 'Close')!)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText(`“${NAME}” is still being sent.`)).toBeInTheDocument()

    // opened again it is the same one, and it cannot be sent a second time
    fireEvent.click(pass())
    const again = screen.getByRole('dialog')
    expect(button(again, 'Sending')).toBeDisabled()
    expect(screen.queryByText(/is still being sent/)).toBeNull()
    fireEvent.click(button(again, 'Close')!)
    await wire.answer(jsonResponse(SENT))
    const line = (await screen.findByText(`“${NAME}” is sent, and waits for a person to look at it.`)).closest<HTMLElement>('[role="status"]')!
    expect(within(line).getByRole('link', { name: 'Follow it' })).toHaveAttribute('href', PR)
    fireEvent.click(within(line).getByRole('button', { name: 'Close' }))
    expect(screen.queryByText(/is sent, and waits/)).toBeNull()
    expect(posts(net)).toHaveLength(2)
  })

  it('a lost answer and a refusal are said there too', async () => {
    const lost = held()
    const first = await open({ [check]: CHECK, [send]: lost.route })
    await press(first.box)
    fireEvent.click(button(first.box, 'Close')!)
    await lost.drop()
    expect(await screen.findByText(`“${NAME}” may have been sent. Look at your pull requests before you send it again.`)).toBeInTheDocument()
    first.unmount()
    teardownLibrary()
    const no = held()
    const second = await open({ [check]: CHECK, [send]: no.route })
    await press(second.box)
    fireEvent.click(button(second.box, 'Close')!)
    await no.answer(jsonResponse({ ...SENT, ok: false, branch: null, pr: null, refusal: 'The branch could not be pushed.' }))
    expect(await screen.findByText(`“${NAME}” was not sent. The branch could not be pushed.`)).toBeInTheDocument()
  })
})

describe('the shared library beside the list', () => {
  const shared = 'GET /api/shared-library?dept=web'
  const sync = 'POST /api/shared-library/sync?dept=web'
  const look = async (): Promise<HTMLElement> => {
    fireEvent.click(await screen.findByRole('button', { name: 'Get the newest' }))
    return screen.findByRole('complementary', { name: 'The shared library' })
  }

  it('what you passed on by hand stands there by its name, also when nothing goes there by itself', async () => {
    const answer = sharedOn({ after_run: false, sent: [{ run: '', by_hand: true, at: '2026-12-24T16:05:00', ok: true, pr: PR, branch: 'share/x', note: '', refusal: '', sent: [{ kind: 'template', name: 'Made-up menu', version: 2 }], skipped: [] }] })
    await mountLibrary('/library', { [shared]: answer, [sync]: answer })
    const panel = await look()
    expect(await within(panel).findByText('Made-up menu, version 2')).toBeInTheDocument()
    expect(within(panel).getByRole('link', { name: /Follow it on GitHub/ })).toHaveAttribute('href', PR)
  })

  it('a look that has no answer says so, and is tried again', async () => {
    let up = false
    await mountLibrary('/library', { [shared]: sharedOn(), [sync]: () => (up ? jsonResponse(sharedOn()) : errorEnvelope(500, 'internal', 'x')) })
    const panel = await look()
    expect(await within(panel).findByText(/^It could not be looked at just now\./)).toBeInTheDocument()
    up = true
    fireEvent.click(within(panel).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(within(panel).queryByText(/could not be looked at/)).toBeNull())
    expect(within(panel).queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})
