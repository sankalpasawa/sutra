/** A message is read once the chat that holds it was on the screen, wherever that chat was opened: the Agent Org then has no dot for it. */
import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LiveChat } from '../components/chat/LiveChat'
import { seenOf } from '../hooks/useUnseenMessages'
import { sessionWire } from '../test/fixtures/chatWire'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

let h: Harness
afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  h.restore()
})
const open = async (sid: string): Promise<void> => {
  const said = [{ id: 7, session_id: sid, role: 'agent', who: 'Menu', kind: 'text', text: 'The menu is set', at: '2026-05-01T09:00:00Z' }]
  h = routeFetch({ [`GET /api/chats/${sid}`]: sessionWire({ id: sid, node_id: 'menu', last_message_id: 7 }), [`GET /api/chats/${sid}/messages?after=0&limit=200`]: { messages: said, next_after: 7 } })
  render(<LiveChat sid={sid} who="Menu" />)
  await screen.findByText('The menu is set')
}

describe('a chat on the screen', () => {
  it('is read up to its newest line', async () => {
    await open('cs_dept_menu')
    await waitFor(() => expect(seenOf('cs_dept_menu')).toBe(7))
  })
  it('in a window nobody can see it is read when the window is shown', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    await open('cs_dept_card')
    await Promise.resolve()
    expect(seenOf('cs_dept_card')).toBe(0)
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(seenOf('cs_dept_card')).toBe(7)
  })
})
