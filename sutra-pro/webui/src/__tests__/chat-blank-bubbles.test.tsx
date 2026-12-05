/** No empty bubble, ever: <LiveChat> mounted on the served path (LIVE, real fetch table by EXACT url, SSE frames pushed in).
 *  Every stored shape of the brief's table is stored in one chat; no drawn `.lc-msg` may be a bare head or hold an empty body,
 *  and a message with nothing to show is not drawn at all. The live turn (rows 15-19) is driven with `chat.partial` and
 *  `chat.live` frames. Nothing here starts a run or a model call: every URL is a GET. */
import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

import { LiveChat } from '../components/chat/LiveChat'
import type { ChatMessageFull } from '../api/chat'
import { block, cardMsg, cards, sessionWire, userWire, wire } from '../test/fixtures/chatWire'

const SID = 'cs_x'
let h: Harness

const table = (messages: ChatMessageFull[]): RouteTable => ({
  [`GET /api/chats/${SID}`]: sessionWire({ id: SID, kind: 'department', node_id: 'web-design' }),
  [`GET /api/chats/${SID}/messages?after=0&limit=200`]: { messages, next_after: messages.at(-1)?.id ?? 0 },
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
    const ids = Array.from(root.querySelectorAll('.lc-msg[data-mid]')).map((el) => el.getAttribute('data-mid'))
    expect(ids).toEqual(drawnIds)

    for (const el of Array.from(root.querySelectorAll('.lc-msg'))) {
      const rest = Array.from(el.children).filter((c) => !c.classList.contains('lc-msg-head'))
      expect(rest.length, `${el.getAttribute('data-mid')} is only a head`).toBeGreaterThan(0)
      expect(rest.some((c) => (c.textContent ?? '').trim() !== ''), `${el.getAttribute('data-mid')} has no words`).toBe(true)
    }
    for (const body of Array.from(root.querySelectorAll('.lc-msg-body'))) expect((body.textContent ?? '').trim(), 'an empty body').not.toBe('')
  })

  it('the shape words: error text, the missing-answer notice, the file list, the card', async () => {
    await mount(SHAPES.map((s) => s.m))
    expect(await screen.findByText('Rate limited')).toBeInTheDocument()
    expect(screen.getByText('The model could not answer.')).toBeInTheDocument()
    expect(screen.getByText('No answer was stored.')).toBeInTheDocument()
    expect(screen.getByText('brief.pdf')).toBeInTheDocument()
    expect(screen.getByText('Your Web Design team is done')).toBeInTheDocument()
    expect(screen.getByText('Your Web Design team is on it')).toBeInTheDocument()
    expect(screen.getByText('On it.')).toBeInTheDocument()
  })

  it('an ordered reply draws text, tool card, text in that order; an older one draws the card first', async () => {
    const root = await mount([
      wire({ id: 1, text: 'one two', ordered: true, blocks: [block('text', 'first words'), block('tool_use', 'ls', { kind: 'run' }), block('tool_result', 'ok'), block('text', 'last words')] }),
      wire({ id: 2, text: 'the reply', blocks: [block('text', 'the reply'), block('tool_use', 'ls', { kind: 'run' }), block('tool_result', 'ok')] }),
    ])
    await screen.findByText('first words')
    const order = (mid: string): string[] =>
      Array.from(root.querySelector(`[data-mid="${mid}"] .lc-msg-body`)!.children).map((c) => (c.querySelector('.as-tool') ? 'fold' : (c.textContent ?? '').trim()))
    expect(order('m-1')).toEqual(['first words', 'fold', 'last words'])
    expect(order('m-2')).toEqual(['fold', 'the reply'])
  })

  it('a user line made only of files draws the file list and no empty text node', async () => {
    const root = await mount([userWire({ id: 1, text: '', attachments: [{ name: 'a.txt' }] })])
    await screen.findByText('a.txt')
    expect(root.querySelector('.lc-msg-body')).toBeNull()
    expect(root.querySelector('.lc-plain')).toBeNull()
  })

  it('a file name longer than the bubble keeps its full name as the tooltip and is the cut-off span of its chip', async () => {
    const long = 'Q3_2026_quarterly_board_report_final_v3_reviewed_by_legal_and_finance_2026_12_04.pdf'
    const root = await mount([userWire({ id: 1, text: 'see the report', attachments: [{ name: long }] })])
    await screen.findByText(long)
    const chip = root.querySelector('.lc-msg-files li')!
    expect(chip.getAttribute('title')).toBe(long)
    expect(chip.querySelector('svg')).not.toBeNull()
    const name = chip.querySelector('.lc-msg-file')!
    expect(name.textContent).toBe(long)
    expect(chip.children).toHaveLength(2) // the icon and the name: nothing else shares the chip's line
  })

  it('a long user line is clamped behind "Show more"', async () => {
    await mount([userWire({ id: 1, text: 'long '.repeat(120) })])
    expect(await screen.findByRole('button', { name: 'Show more' })).toBeInTheDocument()
  })
})

describe('the live turn: one bubble that says it is working, and a finished agent clears it', () => {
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

  it('16. a running turn with no blocks draws ONE bubble with a Working indicator', async () => {
    const root = await mount([])
    frame(1, 'turn.accepted', { attempt_no: 1 })
    frame(2, 'turn.started', { provider: 'claude', model: 'opus' })
    await screen.findByLabelText('Working')
    expect(screen.getAllByLabelText('Working')).toHaveLength(1)
    expect(root.querySelectorAll('.lc-live')).toHaveLength(1)
    expect(root.querySelector('.lc-live .lc-msg-body')).not.toBeNull()
  })

  it('17. a partial with empty text is the same one Working bubble', async () => {
    const root = await mount([])
    partial({ who: 'Audit', delta: '', reset: true })
    await screen.findByLabelText('Working')
    expect(root.querySelectorAll('.lc-live')).toHaveLength(1)
    expect(root.querySelector('.lc-live .lc-msg-who')?.textContent).toBe('Audit')
  })

  it('18. a live block that stays empty is still just the Working bubble', async () => {
    const root = await mount([])
    frame(1, 'turn.accepted', { attempt_no: 1 })
    frame(2, 'turn.started', { provider: 'claude', model: 'opus' })
    frame(3, 'block.start', { type: 'text' }, 'b1')
    frame(4, 'block.end', { status: 'ok', text: '' }, 'b1')
    await screen.findByLabelText('Working')
    expect(screen.getAllByLabelText('Working')).toHaveLength(1)
    expect(root.querySelectorAll('.lc-live .md')).toHaveLength(0)
  })

  it('a partial with words draws them and drops the indicator', async () => {
    await mount([])
    partial({ who: 'Audit', delta: 'Reading the files', reset: true })
    expect(await screen.findByText('Reading the files')).toBeInTheDocument()
    expect(screen.queryByLabelText('Working')).toBeNull()
  })

  it('19. chat.partial {done:true, delta:""} clears the live turn and the Stop button goes', async () => {
    const root = await mount([])
    partial({ who: 'Audit', delta: 'Working on it', reset: true })
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeInTheDocument()
    partial({ who: 'Audit', delta: '', reset: true, done: true })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull())
    expect(root.querySelector('.lc-live')).toBeNull()
  })
})
