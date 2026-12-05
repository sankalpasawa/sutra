/** The org chat as the server stores it: mostly cards with no text (37 of 49 messages of cs_org were). <LiveChat variant="org"
 *  sid="cs_org"> is mounted on the served path with a strict stub for exactly the two reads it makes (any other URL throws).
 *  Cards draw their summary and link; a card with no usable type is not drawn; a blocks-only reply is not hollow. */
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

import { LiveChat } from '../components/chat/LiveChat'
import type { ChatMessageFull } from '../api/chat'
import { block, cardMsg, cards, sessionWire, wire } from '../test/fixtures/chatWire'

let h: Harness
afterEach(() => {
  h?.restore()
  expect(h?.unmatched() ?? []).toEqual([])
})

const STORED: ChatMessageFull[] = [
  wire({ id: 1, text: 'I am the chat agent for the company.' }),
  cardMsg(2, cards.done),
  cardMsg(3, { ...cards.done, title: 'Write the copy', outcome: 'Copy is written.' }),
  cardMsg(4, cards.team_chat),
  cardMsg(5, cards.needs_you),
  cardMsg(6, { kind: 'mystery' }),
  wire({ id: 7, text: '', blocks: [block('tool_use', 'ls', { kind: 'run' }), block('tool_result', 'ok')] }),
]

describe('<LiveChat variant="org" sid="cs_org"> on a thread of cards', () => {
  it('draws every card and nothing hollow; the card with no usable type is not drawn', async () => {
    h = routeFetch({
      'GET /api/chats/cs_org': sessionWire(),
      'GET /api/chats/cs_org/messages?after=0&limit=200': { messages: STORED, next_after: 7 },
    })
    const { container } = render(
      <MemoryRouter>
        <LiveChat sid="cs_org" variant="org" />
      </MemoryRouter>,
    )
    await screen.findByText('I am the chat agent for the company.')

    // every stored message but the unknown card
    expect(container.querySelectorAll('[data-mid]')).toHaveLength(STORED.length - 1)
    expect(container.querySelector('[data-mid="m-6"]')).toBeNull()
    expect(Array.from(container.querySelectorAll('.lc-msg-body')).filter((b) => (b.textContent ?? '').trim() === '')).toHaveLength(0)

    // the two done cards, each with its own words
    expect(screen.getAllByText('Your Web Design team is done')).toHaveLength(2)
    expect(screen.getByText('Copy is written.')).toBeInTheDocument()

    // the team chat card links to the team's own chat
    expect(screen.getByText('Started Web Design')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open its chat' })).toHaveAttribute('href', '/chat/cs_dept_web')

    // the question card: its three options as a read-only list, answered in Attention
    const ask = container.querySelector('[data-mid="m-5"]') as HTMLElement
    expect(within(ask).getAllByRole('listitem')).toHaveLength(3)
    expect(within(ask).getByRole('link', { name: 'Answer in Attention' })).toHaveAttribute('href', '/attention')

    // the blocks-only reply is its collapsed tool card, not an empty bubble
    expect(within(container.querySelector('[data-mid="m-7"]') as HTMLElement).getByRole('button', { name: /read_file ls Done/, expanded: false })).toBeInTheDocument()
  })

  it('the request is exactly the two reads of the brief (no other URL, no write)', async () => {
    h = routeFetch({
      'GET /api/chats/cs_org': sessionWire(),
      'GET /api/chats/cs_org/messages?after=0&limit=200': { messages: STORED, next_after: 7 },
    })
    render(
      <MemoryRouter>
        <LiveChat sid="cs_org" variant="org" />
      </MemoryRouter>,
    )
    await waitFor(() => expect(h.calls().length).toBeGreaterThanOrEqual(2))
    await screen.findByText('I am the chat agent for the company.')
    expect(Array.from(new Set(h.calls().map((c) => `${c.method} ${c.url}`))).sort()).toEqual(['GET /api/chats/cs_org', 'GET /api/chats/cs_org/messages?after=0&limit=200'])
    expect(h.streams()).toEqual(['/api/events?topics=chat'])
  })
})
