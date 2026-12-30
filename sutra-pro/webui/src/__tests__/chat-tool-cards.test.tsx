/** The chat column draws a tool call as the line of a session (components/session/ToolLine), closed until the reader opens it,
 *  and thinking as the shared line. <LiveChat> is mounted on the served path (LIVE, a fetch table by EXACT url, SSE frames pushed in);
 *  every URL is a GET and nothing starts a run or a model call. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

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

const lines = (root: HTMLElement): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('.as-fold'))
const said = (line: HTMLElement): string => (within(line).getAllByRole('button')[0].textContent ?? '').trim()

describe('a settled turn: one closed line for each thing that it did', () => {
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

  it('says in words what was done, three times, and has no fold around them', async () => {
    const root = await mount([three])
    await screen.findByText('Done reading.')
    const found = lines(root)
    expect(found).toHaveLength(3)
    expect(found.map((c) => c.getAttribute('data-open'))).toEqual(['false', 'false', 'false'])
    expect(found.map(said)).toEqual(['Read src/app.ts1 line', 'Ran npm test', 'Looked for “TODO”1 file'])
    expect(screen.queryByText(/tool calls?:/)).toBeNull()
    expect(screen.queryByText('12 passed')).toBeNull() // closed: the output is not in the page yet
  })

  it('a line opens to what the chat stored: what came back', async () => {
    const root = await mount([three])
    await screen.findByText('Done reading.')
    const second = lines(root)[1]
    fireEvent.click(within(second).getByRole('button'))
    expect(second.getAttribute('data-open')).toBe('true')
    expect(within(second).getByText(/12 passed/)).toBeInTheDocument()
    expect(lines(root).map((c) => c.getAttribute('data-open'))).toEqual(['false', 'true', 'false'])
  })

  it('a settled thinking block is one shared line that says nothing was kept, never an invented sentence', async () => {
    const root = await mount([wire({ id: 1, text: 'Answer', blocks: [block('thinking'), block('text', 'Answer')] })])
    await screen.findByText('Answer')
    const row = root.querySelector('[data-state="thinking"]')
    expect(row).toHaveTextContent('what it thought was not kept')
    expect(row!.closest('button')).toBeNull() // nothing to open: the chat stores no thinking text
  })
})

describe('how a call ended', () => {
  it('a failed one says so in red; one with no answer in a turn that broke did not finish; a plain one says nothing more', async () => {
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
    const found = lines(root)
    expect(found.map(said)).toEqual(['Ran rm -rf buildfailed', 'Ran npm run build', 'Ran git pushdid not finish'])
    expect(found.map((c) => c.querySelector('.k-bad') !== null)).toEqual([true, false, false])
    expect(found.map((c) => c.getAttribute('data-state'))).toEqual(['failed', 'done', 'interrupted'])
  })
})

describe('a live turn: the line follows the block', () => {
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

  it('is said as going on, and as done once block.end arrives', async () => {
    const root = await mount([])
    frame(1, 'turn.accepted', { attempt_no: 1 })
    frame(2, 'turn.started', { provider: 'claude', model: 'opus' })
    frame(3, 'block.start', { type: 'tool_use', kind: 'run', name: 'Bash' }, 'b1')
    frame(4, 'block.update', { title: 'npm test', target: '' }, 'b1')

    await waitFor(() => expect(lines(root)).toHaveLength(1))
    const live = lines(root)[0]
    expect(said(live)).toBe('Running npm testnow')
    expect(live.getAttribute('data-open')).toBe('false')

    frame(5, 'block.end', { status: 'ok' }, 'b1')
    await waitFor(() => expect(said(lines(root)[0])).toBe('Ran npm test'))
  })
})

describe('the old fold is gone from the source', () => {
  // the one-line fold and the italic thinking sentence had their own classes; every one of them is deleted, in code and in CSS.
  const files = import.meta.glob('../**/*.{ts,tsx,css}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const gone = /\blc-(fold|think)\b/

  it('reads the real source (a scan of nothing proves nothing)', () => {
    expect(Object.keys(files).length).toBeGreaterThan(100)
    expect(files['../components/chat/Message.tsx']).toContain('ToolLine')
  })

  it('no .lc-fold or .lc-think class remains anywhere in src', () => {
    const left = Object.entries(files)
      .filter(([key]) => !/chat-tool-cards\.test/.test(key))
      .filter(([, code]) => gone.test(code))
      .map(([key]) => key)
    expect(left).toEqual([])
  })
})
