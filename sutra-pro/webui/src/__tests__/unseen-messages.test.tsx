/** The parts the Agent Org's dots, find rows and node card are made of:
 *   - which chat.message frames count as news, and which sessions are unseen (useUnseenMessages)
 *   - the seen marker's durable copy under the old UI's own localStorage key
 *   - the chat hits of GET /api/find mapped to rows that open a chat (api/graph.findChatRows)
 *   - the org-chart node card's actions, and the drift note's "Say" line
 */
import { render, screen, fireEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { noteOf, rememberSeen, seenOf, unseenOf, SEEN_KEY } from '../hooks/useUnseenMessages'
import { findChatRows, type FindOut } from '../api/graph'
import { FIND_FIXTURE } from '../test/fixtures/org/graph'
import { OrgNodeCard, addressOf } from '../components/org/OrgNodeCard'
import { DriftNotes } from '../components/org/DriftNotes'

/* ---------------- what counts as an unseen message ---------------- */

describe('noteOf — the chat.message frames that earn a dot', () => {
  it('takes an agent line in a session', () => {
    expect(noteOf({ session_id: 'cs_0000000000aa', message: { id: 12, who: 'web', ask: '' } })).toEqual({
      sessionId: 'cs_0000000000aa',
      messageId: 12,
    })
  })
  it('skips the owner’s own line, a question put to a function, and anything malformed', () => {
    expect(noteOf({ session_id: 'cs_0000000000aa', message: { id: 12, who: 'user' } })).toBeNull()
    expect(noteOf({ session_id: 'cs_0000000000aa', message: { id: 12, who: 'web', ask: 'identity' } })).toBeNull()
    expect(noteOf({ session_id: '', message: { id: 12, who: 'web' } })).toBeNull()
    expect(noteOf({ session_id: 'cs_0000000000aa', message: { id: 0, who: 'web' } })).toBeNull()
    expect(noteOf({ session_id: 'cs_0000000000aa' })).toBeNull()
    expect(noteOf(null)).toBeNull()
  })
})

describe('unseenOf', () => {
  it('is the sessions whose newest message is above the seen marker', () => {
    const latest = { a: 7, b: 3, c: 1 }
    const seen = (sid: string): number => ({ a: 7, b: 0 } as Record<string, number>)[sid] ?? 0
    expect(Array.from(unseenOf(latest, seen)).sort()).toEqual(['b', 'c'])
  })
})

describe('the seen marker', () => {
  afterEach(() => vi.unstubAllGlobals())
  const fakeStore = (): { store: Record<string, string> } => {
    const store: Record<string, string> = {}
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => void (store[k] = v),
      removeItem: (k: string) => void delete store[k],
      clear: () => void Object.keys(store).forEach((k) => delete store[k]),
      key: () => null,
      length: 0,
    })
    return { store }
  }

  it('writes the old UI’s own key and never goes backwards', () => {
    const { store } = fakeStore()
    rememberSeen('cs_0000000000aa', 7)
    expect(store[`${SEEN_KEY}cs_0000000000aa`]).toBe('7')
    expect(seenOf('cs_0000000000aa')).toBe(7)
    rememberSeen('cs_0000000000aa', 3)
    expect(seenOf('cs_0000000000aa')).toBe(7)
  })

  it('reads 0, and never throws, when there is no usable store', () => {
    vi.stubGlobal('localStorage', {})
    expect(seenOf('cs_0000000000aa')).toBe(0)
    expect(() => rememberSeen('cs_0000000000aa', 4)).not.toThrow()
  })
})

/* ---------------- the chat hits of GET /api/find ---------------- */

describe('findChatRows', () => {
  const out: FindOut = {
    teams: [],
    messages: [
      { session_id: 'cs_0123456789ab', message_id: 3, title: 'Menu chat', snippet: 'the summer  menu', at: '', archived: true },
      { session_id: 'cs_org', message_id: 0, title: '', snippet: 'plan the week', at: '', archived: false },
      { session_id: 'not a session', message_id: 1, title: 'Odd', snippet: '', at: '' },
    ],
  }
  const rows = findChatRows(out)

  it('routes an openable session to the app’s own chat page', () => {
    expect(rows[0]).toEqual({ sessionId: 'cs_0123456789ab', label: 'Menu chat', snippet: 'the summer menu', older: true, route: '/chat/cs_0123456789ab' })
    expect(rows[1]).toEqual({ sessionId: 'cs_org', label: 'cs_org', snippet: 'plan the week', older: false, route: '/chat/cs_org' })
  })
  it('never puts an id that is not a session into a link', () => {
    expect(rows[2].route).toBeNull()
  })
  it('is empty, not sample, for a malformed answer — and maps a real find answer', () => {
    expect(findChatRows(null)).toEqual([])
    expect(findChatRows({ teams: [] })).toEqual([])
    expect(findChatRows(FIND_FIXTURE)[0].route).toBe('/chat/cs_0000000000aa')
  })
})

/* ---------------- the org-chart node card ---------------- */

describe('OrgNodeCard', () => {
  const nodes = [
    { id: 'root', kind: 'root', name: 'Sutra Pro', parent_id: null },
    { id: 'bakery', kind: 'department', name: 'Bakery site', parent_id: 'root', purpose: 'A menu and a booking page' },
    { id: 'menu', kind: 'division', name: 'Menu', parent_id: 'bakery' },
  ]

  it('addressOf names the chain down to a division and nothing for a team', () => {
    expect(addressOf(nodes, 'menu')).toBe('Bakery site > Menu')
    expect(addressOf(nodes, 'bakery')).toBe('')
  })

  it('a team card offers Open team page, Show in graph and Open chat with that node’s id', () => {
    const shown: string[] = []
    const teams: string[] = []
    const chats: string[] = []
    let closed = 0
    render(
      <OrgNodeCard
        node={nodes[1]}
        nodes={nodes}
        mark={{ mark: 'add', tag: 'added by task: Bakery site' }}
        onClose={() => (closed += 1)}
        onShowInGraph={(id) => shown.push(id)}
        onOpenChat={(id) => chats.push(id)}
        onOpenTeam={(id) => teams.push(id)}
        onOpenSessions={() => {}}
      />,
    )
    expect(screen.queryByRole('link', { name: 'Open agent view' })).toBeNull() // no anchor to the old page any more
    expect(screen.getByText('added by task: Bakery site')).toBeInTheDocument()
    expect(screen.getByText('A menu and a booking page')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open team page' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show in graph' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open chat' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(teams).toEqual(['bakery'])
    expect(shown).toEqual(['bakery'])
    expect(chats).toEqual(['bakery'])
    expect(closed).toBe(1)
  })

  it('a division has no team page, shows its address, and still opens its chat', () => {
    const chats: string[] = []
    render(<OrgNodeCard node={nodes[2]} nodes={nodes} onClose={() => {}} onShowInGraph={() => {}} onOpenChat={(id) => chats.push(id)} onOpenTeam={() => {}} onOpenSessions={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Open team page' })).toBeNull()
    expect(screen.getByText('Bakery site > Menu')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open chat' }))
    expect(chats).toEqual(['menu'])
  })
})

/* ---------------- the drift note's "Say" line ---------------- */

describe('DriftNotes — the suggestion', () => {
  const out = {
    notes: [{ kind: 'quiet' as const, nodes: [{ id: 'brand', label: 'Brand' }], words: 'Brand has had no work for a while.', say: 'Close the Brand division' }],
    total: 1,
  }

  it('hands the exact words to onSay when the screen wired one', () => {
    const said: string[] = []
    render(<DriftNotes out={out} onNodeClick={() => {}} onSay={(t) => said.push(t)} />)
    fireEvent.click(screen.getByRole('button', { name: '“Close the Brand division”' }))
    expect(said).toEqual(['Close the Brand division'])
  })

  it('a node name inside the sentence opens that node', () => {
    const picked: string[] = []
    render(<DriftNotes out={out} onNodeClick={(id) => picked.push(id)} onSay={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Brand' }))
    expect(picked).toEqual(['brand'])
  })

  it('with no onSay the suggestion is static text (what the screen must not leave it as)', () => {
    const { container } = render(<DriftNotes out={out} onNodeClick={() => {}} />)
    expect(container.querySelector('.ocsay q')).not.toBeNull()
    expect(screen.queryByRole('button', { name: '“Close the Brand division”' })).toBeNull()
  })
})
