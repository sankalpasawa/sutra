/** No empty bubble, ever: <LiveChat> mounted on the served path (LIVE, real fetch table by EXACT url, SSE frames pushed in).
 *  Every stored shape of the brief's table is stored in one chat; no drawn message may hold nothing but its face and its time,
 *  and a message with nothing to show is not drawn at all. The live turn (rows 15-19) is driven with `chat.partial` and
 *  `chat.live` frames. Nothing here starts a run or a model call: the one write is the stop. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

import { LiveChat } from '../components/chat/LiveChat'
import type { ChatMessageFull } from '../api/chat'
import { block, cardMsg, cards, sessionWire, userWire, wire } from '../test/fixtures/chatWire'

const SID = 'cs_x'
let h: Harness

const table = (messages: ChatMessageFull[]): RouteTable => ({
  [`GET /api/chats/${SID}`]: sessionWire({ id: SID, kind: 'department', node_id: 'web-design' }),
  [`GET /api/chats/${SID}/messages?after=0&limit=200`]: { messages, next_after: messages.at(-1)?.id ?? 0 },
  [`POST /api/chats/${SID}/direct/stop`]: { session_id: SID, stopped: true },
})

async function mount(messages: ChatMessageFull[]): Promise<HTMLElement> {
  h = routeFetch(table(messages))
  const { container } = render(
    <MemoryRouter>
      <LiveChat sid={SID} variant="team" who="Sutra" />
    </MemoryRouter>,
  )
  await waitFor(() => expect(h.calls().map((c) => c.url)).toContain(`/api/chats/${SID}/messages?after=0&limit=200`))
  await screen.findByRole('complementary')
  return container
}

afterEach(() => {
  h?.restore()
  // the stub rejects any URL not in its table, and app code may swallow that: assert none was asked for.
  expect(h?.unmatched() ?? []).toEqual([])
})

/** The stored shapes of the brief's table (rows 1, 2, 4-14; 3 is an unsent line and 14's reply is filtered by the hook). */
const SHAPES: Array<{ row: string; m: ChatMessageFull; drawn: boolean }> = [
  { row: '1', m: userWire({ id: 1, text: 'Build it' }), drawn: true },
  { row: '2', m: userWire({ id: 2, text: '', attachments: [{ name: 'brief.pdf' }] }), drawn: true },
  { row: '4', m: wire({ id: 3, text: 'Plain answer' }), drawn: true },
  { row: '5', m: wire({ id: 4, text: 'one two', ordered: true, blocks: [block('text', 'one'), block('tool_use', 'ls', { kind: 'run' }), block('tool_result', 'ok'), block('text', 'two')] }), drawn: true },
  { row: '6', m: wire({ id: 5, text: 'Legacy answer', blocks: [block('tool_use', 'ls', { kind: 'run' }), block('tool_result', 'ok')] }), drawn: true },
  { row: '7', m: wire({ id: 6, text: '', blocks: [block('thinking')] }), drawn: true },
  { row: '8', m: wire({ id: 7, text: '', blocks: [block('tool_use', 'ls'), block('tool_result', 'ok')] }), drawn: true },
  { row: '9', m: cardMsg(8, cards.done), drawn: true },
  { row: '10', m: cardMsg(9, cards.task, { text: 'On it.' }), drawn: true },
  { row: '11a', m: wire({ id: 10, kind: 'error', state: 'error', text: 'Rate limited' }), drawn: true },
  { row: '11b', m: wire({ id: 11, kind: 'error', state: 'error', text: '' }), drawn: true },
  { row: '12', m: wire({ id: 12, kind: 'note', text: 'Switched model' }), drawn: true },
  { row: '13a', m: wire({ id: 13, text: '' }), drawn: false },
  { row: '13b', m: wire({ id: 14, text: '', state: 'error' }), drawn: true },
  { row: '14', m: wire({ id: 15, text: 'old try', superseded: true }), drawn: false },
  { row: '13c', m: wire({ id: 17, text: '  \n\t ' }), drawn: false },
  { row: 'no-type card', m: cardMsg(16, { kind: 'mystery' }), drawn: false },
]

describe('the stored shapes: nothing hollow is drawn', () => {
  it('every drawn message holds more than its head, no body is empty, and the blank ones are absent', async () => {
    const root = await mount(SHAPES.map((s) => s.m))
    await screen.findByText('Plain answer')

    const drawnIds = SHAPES.filter((s) => s.drawn).map((s) => `m-${s.m.id}`)
    const ids = Array.from(root.querySelectorAll('[data-mid]')).map((el) => el.getAttribute('data-mid'))
    expect(ids).toEqual(drawnIds)

    for (const el of Array.from(root.querySelectorAll('[data-mid]'))) {
      const said = Array.from((el.querySelector('.ch-said') ?? el).children).filter((c) => c.tagName !== 'TIME')
      expect(said.length, `${el.getAttribute('data-mid')} is only a face`).toBeGreaterThan(0)
      for (const part of said) expect((part.textContent ?? '').trim(), `${el.getAttribute('data-mid')} holds an empty part`).not.toBe('')
    }
  })

  it('the shape words: error text, the missing-answer notice, the file list, the card', async () => {
    await mount(SHAPES.map((s) => s.m))
    expect(await screen.findByText('Rate limited')).toBeInTheDocument()
    expect(screen.getByText('The model could not answer.')).toBeInTheDocument()
    expect(screen.getByText('No answer was stored.')).toBeInTheDocument()
    expect(screen.getByText('brief.pdf')).toBeInTheDocument()
    expect(screen.getByText('Your Web Design team is done')).toBeInTheDocument()
    expect(screen.getByText('Your Web Design team has this to do')).toBeInTheDocument()
    expect(screen.getByText('On it.')).toBeInTheDocument()
  })

  it('an ordered reply draws text, what it did, text in that order; an older one draws what it did first', async () => {
    const root = await mount([
      wire({ id: 1, text: 'one two', ordered: true, blocks: [block('text', 'first words'), block('tool_use', 'ls', { kind: 'run' }), block('tool_result', 'ok'), block('text', 'last words')] }),
      wire({ id: 2, text: 'the reply', blocks: [block('text', 'the reply'), block('tool_use', 'ls', { kind: 'run' }), block('tool_result', 'ok')] }),
    ])
    await screen.findByText('first words')
    const order = (mid: string): string[] =>
      Array.from(root.querySelector(`[data-mid="${mid}"] .ch-said`)!.children).filter((c) => c.tagName !== 'TIME').map((c) => (c.querySelector('.as-fold') ? 'fold' : (c.textContent ?? '').trim()))
    expect(order('m-1')).toEqual(['first words', 'fold', 'last words'])
    expect(order('m-2')).toEqual(['fold', 'the reply'])
  })

  it('a user line made only of files draws the file list and no empty text node', async () => {
    const root = await mount([userWire({ id: 1, text: '', attachments: [{ name: 'a.txt' }] })])
    await screen.findByText('a.txt')
    expect(root.querySelector('.ch-bubble')).toBeNull()
  })

  it('a file name longer than the bubble keeps its full name as the tooltip and is the cut-off span of its chip', async () => {
    const long = 'Q3_2026_quarterly_board_report_final_v3_reviewed_by_legal_and_finance_2026_12_04.pdf'
    const root = await mount([userWire({ id: 1, text: 'see the report', attachments: [{ name: long }] })])
    await screen.findByText(long)
    const chip = root.querySelector('.ch-files li')!
    expect(chip.getAttribute('title')).toBe(long)
    expect(chip.querySelector('svg')).not.toBeNull()
    const name = chip.querySelector('.k-ell')!
    expect(name.textContent).toBe(long)
    expect(chip.children).toHaveLength(2) // the icon and the name: nothing else shares the chip's line
  })

  it('a long user line is clamped behind "Show more"', async () => {
    await mount([userWire({ id: 1, text: 'long '.repeat(120) })])
    expect(await screen.findByRole('button', { name: 'Show more' })).toBeInTheDocument()
  })
})

describe('the live turn: one line that says it is working, and a finished agent clears it', () => {
  const partial = (data: Record<string, unknown>): void => act(() => h.emit('chat.partial', { session_id: SID, message_id: 0, ...data }))
  const frame = (seq: number, type: string, payload: Record<string, unknown> = {}, blockId?: string): void =>
    act(() =>
      h.emit('chat.live', {
        v: 1,
        conversation_id: SID,
        generation_id: 'gen-1',
        message_id: 5,
        attempt: 1,
        seq,
        ts: '2026-12-05T10:00:00.000Z',
        type,
        payload,
        ...(blockId ? { block_id: blockId } : {}),
      }),
    )

  it('16. a running turn with no blocks says once what goes on', async () => {
    const root = await mount([])
    frame(1, 'turn.accepted', { attempt_no: 1 })
    frame(2, 'turn.started', { provider: 'claude', model: 'opus' })
    expect(await screen.findByRole('status')).toHaveTextContent('Thinking…')
    expect(root.querySelectorAll('[aria-live] .ch-said > *')).toHaveLength(1)
  })

  it('17. a partial with empty text says the same one line', async () => {
    const root = await mount([])
    partial({ who: 'Audit', delta: '', reset: true })
    expect(await screen.findByRole('status')).toHaveTextContent('Thinking…')
    expect(root.querySelectorAll('[aria-live]')).toHaveLength(1)
  })

  it('18. a live block that stays empty draws nothing of its own', async () => {
    const root = await mount([])
    frame(1, 'turn.accepted', { attempt_no: 1 })
    frame(2, 'turn.started', { provider: 'claude', model: 'opus' })
    frame(3, 'block.start', { type: 'text' }, 'b1')
    frame(4, 'block.end', { status: 'ok', text: '' }, 'b1')
    expect(await screen.findByRole('status')).toHaveTextContent('Thinking…')
    expect(root.querySelectorAll('[aria-live] .md')).toHaveLength(0)
  })

  it('a partial with words draws them and drops the indicator', async () => {
    await mount([])
    partial({ who: 'Audit', delta: 'Reading the files', reset: true })
    expect(await screen.findByText('Reading the files')).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('19. chat.partial {done:true, delta:""} clears the live turn and the Stop button goes', async () => {
    const root = await mount([])
    expect(root.querySelector('.ch-scroll')).not.toHaveClass('low')
    partial({ who: 'Audit', delta: 'Working on it', reset: true })
    expect(await screen.findByRole('button', { name: 'Stop the answer' })).toBeInTheDocument()
    partial({ who: 'Audit', delta: '', reset: true, done: true })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop the answer' })).toBeNull())
    expect(root.querySelector('[aria-live]')).toBeNull()
    // the newest words stay over the message box when the answer is whole
    expect(root.querySelector('.ch-scroll')).toHaveClass('low')
  })

  it('"Stop the answer" asks the server to stop this chat, once', async () => {
    await mount([])
    partial({ who: 'Audit', delta: 'Working on it', reset: true })
    fireEvent.click(await screen.findByRole('button', { name: 'Stop the answer' }))
    await waitFor(() => expect(h.calls().filter((c) => c.method === 'POST').map((c) => c.url)).toEqual([`/api/chats/${SID}/direct/stop`]))
  })
})
