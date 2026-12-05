/** The chat column draws a tool call as the shared session card (components/session/ToolCard), collapsed until the reader opens it,
 *  and thinking as the shared row. <LiveChat> is mounted on the served path (LIVE, a fetch table by EXACT url, SSE frames pushed in);
 *  every URL is a GET and nothing starts a run or a model call. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

import { LiveChat } from '../components/chat/LiveChat'
import type { ChatMessageFull } from '../api/chat'
import { block, sessionWire, wire } from '../test/fixtures/chatWire'

const SID = 'cs_x'
let h: Harness

async function mount(messages: ChatMessageFull[]): Promise<HTMLElement> {
  h = routeFetch({
    [`GET /api/chats/${SID}`]: sessionWire({ id: SID, kind: 'department', node_id: 'web-design' }),
    [`GET /api/chats/${SID}/messages?after=0&limit=200`]: { messages, next_after: messages.at(-1)?.id ?? 0 },
  })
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

const cards = (root: HTMLElement): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('.as-tool'))
const word = (card: HTMLElement): string => (card.querySelector('.as-status')?.textContent ?? '').trim()

describe('a settled turn: one collapsed card per tool call', () => {
  const three = wire({
    id: 1,
    text: 'Done reading.',
    blocks: [
      block('tool_use', 'src/app.ts', { kind: 'read', name: 'Read' }),
      block('tool_result', 'export const app = 1', { kind: 'read' }),
      block('tool_use', 'npm test', { kind: 'run', name: 'Bash' }),
      block('tool_result', '12 passed', { kind: 'run' }),
      block('tool_use', 'TODO', { kind: 'search', name: 'Grep' }),
      block('tool_result', 'none found', { kind: 'search' }),
      block('text', 'Done reading.'),
    ],
  })

  it('draws three collapsed cards with their names and one-line summaries, and no one-line fold', async () => {
    const root = await mount([three])
    await screen.findByText('Done reading.')
    const found = cards(root)
    expect(found).toHaveLength(3)
    expect(found.map((c) => c.getAttribute('data-open'))).toEqual(['false', 'false', 'false'])
    expect(found.map((c) => c.querySelector('.as-tool-name')?.textContent)).toEqual(['Read', 'Bash', 'Grep'])
    expect(found.map((c) => c.querySelector('.as-tool-sum')?.textContent)).toEqual(['src/app.ts', 'npm test', 'TODO'])
    expect(found.map(word)).toEqual(['Done', 'Done', 'Done'])
    expect(screen.queryByText(/tool calls?:/)).toBeNull()
    expect(screen.queryByText('12 passed')).toBeNull() // closed: the output is not in the page yet
  })

  it('opening a card shows what the chat stored (the output); there is no Input section, because none is stored', async () => {
    const root = await mount([three])
    await screen.findByText('Done reading.')
    const second = cards(root)[1]
    fireEvent.click(within(second).getByRole('button'))
    expect(second.getAttribute('data-open')).toBe('true')
    expect(within(second).getByText('12 passed')).toBeInTheDocument()
    expect(within(second).queryByText('Input')).toBeNull()
    expect(cards(root).map((c) => c.getAttribute('data-open'))).toEqual(['false', 'true', 'false'])
  })

  it('a settled thinking block is one shared row that says nothing was kept, never an invented sentence', async () => {
    const root = await mount([wire({ id: 1, text: 'Answer', blocks: [block('thinking'), block('text', 'Answer')] })])
    await screen.findByText('Answer')
    const row = root.querySelector('[data-kind="thinking"]')
    expect(row).not.toBeNull()
    expect(row!.querySelector('button')).toBeNull() // nothing to open: the chat stores no thinking text
  })
})

describe('how a call ended', () => {
  it('a failed result tints the card and says Failed; a call with no result in a failed turn says Interrupted; a plain call says Done', async () => {
    const root = await mount([
      wire({
        id: 1,
        kind: 'error',
        state: 'error',
        text: 'It stopped.',
        ordered: true,
        blocks: [
          block('tool_use', 'rm -rf build', { kind: 'run', name: 'Bash' }),
          block('tool_result', 'permission denied', { kind: 'run', is_error: true }),
          block('tool_use', 'npm run build', { kind: 'run', name: 'Bash' }),
          block('tool_result', 'built', { kind: 'run' }),
          block('tool_use', 'git push', { kind: 'run', name: 'Bash' }),
        ],
      }),
    ])
    await screen.findByText('It stopped.')
    const found = cards(root)
    expect(found.map(word)).toEqual(['Failed', 'Done', 'Interrupted'])
    expect(found.map((c) => c.classList.contains('as-tool-failed'))).toEqual([true, false, false])
    expect(found.map((c) => c.getAttribute('data-status'))).toEqual(['failed', 'done', 'interrupted'])
  })
})

describe('a live turn: the card follows the block', () => {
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

  it('a tool_use block is Running with a spinner (collapsed) and Done once block.end arrives', async () => {
    const root = await mount([])
    frame(1, 'turn.accepted', { attempt_no: 1 })
    frame(2, 'turn.started', { provider: 'claude', model: 'opus' })
    frame(3, 'block.start', { type: 'tool_use', kind: 'run', name: 'Bash' }, 'b1')
    frame(4, 'block.update', { title: 'npm test', target: '' }, 'b1')

    await waitFor(() => expect(cards(root)).toHaveLength(1))
    const live = cards(root)[0]
    expect(word(live)).toBe('Running')
    expect(live.getAttribute('data-status')).toBe('running')
    expect(live.getAttribute('data-open')).toBe('false')
    expect(live.querySelector('.as-spin')).not.toBeNull()
    expect(live.querySelector('.as-tool-name')?.textContent).toBe('Bash')
    expect(live.querySelector('.as-tool-sum')?.textContent).toBe('npm test')

    frame(5, 'block.end', { status: 'ok' }, 'b1')
    await waitFor(() => expect(word(cards(root)[0])).toBe('Done'))
    expect(cards(root)[0].querySelector('.as-spin')).toBeNull()
  })
})

describe('the old fold is gone from the source', () => {
  // the one-line fold and the italic thinking sentence had their own classes; every one of them is deleted, in code and in CSS.
  const files = import.meta.glob('../**/*.{ts,tsx,css}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const gone = /\blc-(fold|think)\b/

  it('reads the real source (a scan of nothing proves nothing)', () => {
    expect(Object.keys(files).length).toBeGreaterThan(100)
    expect(files['../components/chat/LiveChat.tsx']).toContain('ToolCard')
  })

  it('no .lc-fold or .lc-think class remains anywhere in src', () => {
    const left = Object.entries(files)
      .filter(([key]) => !/chat-tool-cards\.test/.test(key))
      .filter(([, code]) => gone.test(code))
      .map(([key]) => key)
    expect(left).toEqual([])
  })
})
