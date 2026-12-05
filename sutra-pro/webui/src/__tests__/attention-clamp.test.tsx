import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { bootServed, routeFetch, type Harness } from '../test/liveHarness'

/** A team's question on the served Attention screen clamps to 5 lines behind "Show more"; the answer box is 3 rows. */

const LONG = Array.from({ length: 30 }, (_, i) => `Thread ${i + 1} looked urgent, so this is the long way of saying so.`).join(' ')
const ask = (text: string): Record<string, unknown> => ({
  message_id: 7,
  session_id: 'cs_dept_inbox',
  kind: 'question',
  dept_id: 'inbox',
  dept_name: 'Inbox digest',
  text,
  options: [],
  asked_at: '2026-12-04T09:00:00Z',
  waiting_s: 10,
  stale: false,
})

let net: Harness
let unboot: () => void

async function mount(text: string): Promise<void> {
  net = routeFetch({
    'GET /api/needs-you': [ask(text)],
    'GET /api/heads-up': [],
    'GET /api/ops/attention': { quiet_hours: null, nudges_per_hour: 0 },
    'GET /api/limits': {},
  })
  unboot = bootServed()
  vi.resetModules()
  const { AttentionScreen } = await import('../screens/AttentionScreen')
  render(
    <MemoryRouter>
      <AttentionScreen />
    </MemoryRouter>,
  )
}

afterEach(() => {
  net?.restore()
  unboot?.()
  vi.resetModules()
})

describe('Attention: the question clamps', () => {
  it('a 1,800-character question is clamped with a "Show more" that expands it and a "Show less" that folds it', async () => {
    expect(LONG.length).toBeGreaterThan(1500)
    await mount(LONG)
    const q = await screen.findByText(LONG)
    expect(q).toHaveClass('atc-q')
    expect(q).toHaveAttribute('data-clamped', 'true')
    expect(q).toHaveClass('clamp-5')
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(q).toHaveAttribute('data-clamped', 'false')
    expect(q).not.toHaveClass('clamp-5')
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(q).toHaveAttribute('data-clamped', 'true')
    expect(net.unmatched()).toEqual([])
  })

  it('a 60-character question has no toggle and is not clamped', async () => {
    const short = 'Keep working on the digest, or take it as it is right now?'
    expect(short.length).toBeLessThan(80)
    await mount(short)
    const q = await screen.findByText(short)
    expect(q).toHaveAttribute('data-clamped', 'false')
    expect(screen.queryByRole('button', { name: /show (more|less)/i })).not.toBeInTheDocument()
  })

  it('the answer box is 3 rows tall', async () => {
    await mount('What should the digest cover?')
    const box = await screen.findByRole('textbox', { name: 'Your answer to Inbox digest' })
    expect(box).toHaveAttribute('rows', '3')
  })
})
