/** SUT-75: a long line in the team chat (the brief of run j2-20261210-050105-f827 was 5,439 characters) showed, expanded ("Show less"
 *  visible), only its first ~2,000 characters, cut mid-word. The data was whole (API, DOM): the cut was a sticky bar of the chat over the
 *  scroller's last lines. Expanded shows every character; collapsed ends with "…".
 *  <LiveChat> on the served path (real fetch table by EXACT url), as the team page mounts it. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

import { LiveChat } from '../components/chat/LiveChat'
import { sessionWire, userWire, wire } from '../test/fixtures/chatWire'
import layoutCss from '../styles/layout.css?raw'
import chatCss from '../styles/chat.css?raw'

const SID = 'cs_long'
let h: Harness

/** 5,439 characters of words, no line breaks, ending in a word that must be seen whole. */
const words = (n: number, last: string): string => {
  let t = ''
  for (let i = 0; t.length < n - last.length - 1; i += 1) t += `word${i} `
  return (t + last).slice(-n)
}
const BRIEF = words(5439, 'feedback.')

afterEach(() => {
  h?.restore()
  expect(h?.unmatched() ?? []).toEqual([])
})

async function mount(): Promise<HTMLElement> {
  h = routeFetch({
    [`GET /api/chats/${SID}`]: sessionWire({ id: SID, kind: 'department', node_id: 'pulse' }),
    [`GET /api/chats/${SID}/messages?after=0&limit=200`]: {
      messages: [userWire({ id: 1, text: BRIEF }), wire({ id: 2, text: BRIEF })],
      next_after: 2,
    },
  })
  const { container } = render(
    <MemoryRouter>
      <LiveChat sid={SID} variant="team" who="Chief of Staff" />
    </MemoryRouter>,
  )
  await waitFor(() => expect(container.querySelectorAll('[data-clamped]').length).toBe(2))
  return container
}

describe('a long message in the team chat (SUT-75)', () => {
  it('expanded shows the whole text, for the owner and for the team', async () => {
    const root = await mount()
    for (const btn of screen.getAllByRole('button', { name: 'Show more' })) fireEvent.click(btn)
    expect(screen.getAllByRole('button', { name: 'Show less' })).toHaveLength(2)
    for (const body of Array.from(root.querySelectorAll('[data-clamped]'))) {
      expect(body.getAttribute('data-clamped')).toBe('false')
      const text = (body.textContent ?? '').trim()
      expect(text.length).toBeGreaterThanOrEqual(BRIEF.length - 1)
      expect(text.endsWith('feedback.')).toBe(true)
      expect(text.endsWith('…')).toBe(false)
    }
  })

  it('collapsed ends with an ellipsis: the browser draws it from the clamp (measured in Chromium for SUT-75)', async () => {
    const root = await mount()
    const [yours, answer] = Array.from(root.querySelectorAll('[data-clamped]'))
    for (const [body, lines] of [[yours!, 8], [answer!, 5]] as const) {
      expect(body.getAttribute('data-clamped')).toBe('true')
      expect(body.classList.contains(`clamp-${lines}`)).toBe(true)
    }
    const five = /\.clamp-2,\s*\.clamp-3,\s*\.clamp-5\s*\{([^}]*)\}/.exec(layoutCss)?.[1] ?? ''
    const eight = /\.clamp-8\s*\{([^}]*)\}/.exec(layoutCss)?.[1] ?? ''
    for (const rule of [five, eight]) {
      expect(rule).toMatch(/display:\s*-webkit-box/)
      expect(rule).toMatch(/-webkit-box-orient:\s*vertical/)
      expect(rule).toMatch(/overflow:\s*hidden/)
    }
    expect(/\.clamp-5\s*\{[^}]*-webkit-line-clamp:\s*5/.test(layoutCss)).toBe(true)
    expect(eight).toMatch(/-webkit-line-clamp:\s*8/)
  })

  it('nothing in the chat is sticky, so nothing sits over the end of a long message', () => {
    // the cut the owner saw: a bar with `position: sticky; bottom: 0` inside the chat's scroller, opaque over its last lines, so an expanded
    // message read as cut mid-word at about 2,000 characters (1280x900)
    expect(chatCss).toMatch(/\.ch-scroll\b/)
    expect(chatCss).not.toMatch(/position:\s*sticky/)
  })
})
