import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

// The ring itself (500 events) is the feed hook's, proven in use-session-feed.test.tsx. What the VIEW does with a windowed feed
// is proven here with a canned feed, because drawing the rows of every window in jsdom would only prove that jsdom is slow.
const feedBox = vi.hoisted(() => ({ feed: null as unknown }))
vi.mock('../hooks/useSessionFeed', async (importOriginal) => {
  const real = await importOriginal<typeof import('../hooks/useSessionFeed')>()
  return { ...real, useSessionFeed: () => feedBox.feed }
})

import type { SessionFeed } from '../hooks/useSessionFeed'
import { ApiError } from '../api/client'
import { AgentSession } from '../components/session/AgentSession'
import { userPrompt } from '../test/sessionKit'

const jumpToLatest = vi.fn()
const loadEarlier = vi.fn()
const refresh = vi.fn()

function feed(over: Partial<SessionFeed> = {}): SessionFeed {
  return {
    status: 'ready',
    resolved: { sid: 'cs_w' },
    events: [userPrompt(0, 'The prompt in view')],
    meta: null,
    live: false,
    liveCall: null, messages: [],
    resume: null,
    source: 'claude',
    reason: '',
    agent: null,
    skipped: {},
    error: null,
    hasEarlier: true,
    droppedOldest: 0,
    loadingEarlier: false,
    windowed: false,
    loadEarlier,
    refresh,
    jumpToLatest,
    q: '',
    setQuery: vi.fn(),
    ...over,
  }
}

let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  jumpToLatest.mockReset()
  loadEarlier.mockReset()
  refresh.mockReset()
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  expect(said).toEqual([])
})

describe('a windowed session (paging back past the cap dropped the newest end)', () => {
  it('says it is an older part, and "Go to the newest" reads the newest again', () => {
    feedBox.feed = feed({ windowed: true })
    render(<AgentSession sessionId="cs_w" />)
    expect(screen.getByText('This is an older part of the session. What came after it is not loaded.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Go to the newest' }))
    expect(jumpToLatest).toHaveBeenCalledTimes(1)
  })

  it('a session that is not windowed has no such notice and no button', () => {
    feedBox.feed = feed({ windowed: false })
    render(<AgentSession sessionId="cs_w" />)
    expect(screen.queryByText(/older part/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Go to the newest/ })).toBeNull()
  })

  it('"Show what came before" asks the feed to page back; while it loads the button is disabled and says so', () => {
    feedBox.feed = feed()
    const { rerender } = render(<AgentSession sessionId="cs_w" />)
    fireEvent.click(screen.getByRole('button', { name: 'Show what came before' }))
    expect(loadEarlier).toHaveBeenCalledTimes(1)
    feedBox.feed = feed({ loadingEarlier: true })
    rerender(<AgentSession sessionId="cs_w" />)
    expect(screen.getByRole('button', { name: 'Loading what came before' })).toBeDisabled()
  })

  it('an error while following keeps what is on screen and offers Try again', () => {
    feedBox.feed = feed({ error: new ApiError(409, 'busy', 'The server went away.') })
    render(<AgentSession sessionId="cs_w" />)
    expect(screen.getByText('The prompt in view')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('The session could not be read again: The server went away.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
