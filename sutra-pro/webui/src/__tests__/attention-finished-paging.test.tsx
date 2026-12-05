import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { bootServed, routeFetch, type Harness } from '../test/liveHarness'

/** "Finished lately" on the served Attention screen: a closed Disclosure over a pager of 10 rows a page. Every URL is an exact
 *  match in the harness table; a URL that is not listed throws (and shows in `unmatched()`). */

const finishedRow = (n: number): Record<string, unknown> => ({
  kind: 'finished',
  tone: 'ok',
  task_id: `tsk_${String(n).padStart(12, '0')}`,
  dept_id: `team-${n}`,
  dept_name: `Team ${n}`,
  title: `Work ${n}`,
  status: 'done',
  text: `Team ${n} finished`,
  since_s: 100 + n,
  retry: false,
})
const problemRow = (n: number): Record<string, unknown> => ({
  kind: 'problem',
  tone: 'err',
  task_id: `tsk_a${String(n).padStart(11, '0')}`,
  dept_id: `prob-${n}`,
  dept_name: `Problem ${n}`,
  title: 'Sort',
  status: 'crashed',
  text: `Problem ${n} ran into a problem`,
  since_s: 60,
  retry: true,
})
const needsRow = (n: number): Record<string, unknown> => ({
  message_id: 100 + n,
  session_id: `cs_dept_ask${n}`,
  kind: 'question',
  dept_id: `ask-${n}`,
  dept_name: `Asker ${n}`,
  text: `Question number ${n}?`,
  options: [],
  asked_at: '2026-12-04T09:00:00Z',
  waiting_s: 10,
  stale: false,
})

let net: Harness
let unboot: () => void

async function mount(needs: unknown[], heads: unknown[]): Promise<void> {
  net = routeFetch({
    'GET /api/needs-you': needs,
    'GET /api/heads-up': heads,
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

describe('Attention: "Finished lately" is a closed, paged disclosure', () => {
  it('is closed on mount with its rows unmounted; opening shows 10 of 14, page 2 shows 4, and no "+N more" exists', async () => {
    await mount([], Array.from({ length: 14 }, (_, i) => finishedRow(i + 1)))
    const head = await screen.findByRole('button', { name: 'Finished lately (14)' })
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Work 1')).not.toBeInTheDocument()
    expect(screen.queryByText('1–10 of 14')).not.toBeInTheDocument()

    fireEvent.click(head)
    expect(head).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('1–10 of 14')).toBeInTheDocument()
    expect(screen.getByText('Work 1')).toBeInTheDocument()
    expect(screen.getByText('Work 10')).toBeInTheDocument()
    expect(screen.queryByText('Work 11')).not.toBeInTheDocument()
    expect(document.querySelectorAll('li.atc-fin')).toHaveLength(10)

    fireEvent.click(within(screen.getByRole('navigation', { name: 'Finished runs pages' })).getByRole('button', { name: 'Page 2' }))
    expect(screen.getByText('11–14 of 14')).toBeInTheDocument()
    expect(document.querySelectorAll('li.atc-fin')).toHaveLength(4)
    expect(screen.getByText('Work 11')).toBeInTheDocument()
    expect(screen.queryByText('Work 1')).not.toBeInTheDocument()

    expect(screen.queryByRole('button', { name: /\+\d+ more/ })).not.toBeInTheDocument()
    expect(net.unmatched()).toEqual([])
  })

  it('shows no pager when the rows fit one page', async () => {
    await mount([], Array.from({ length: 10 }, (_, i) => finishedRow(i + 1)))
    fireEvent.click(await screen.findByRole('button', { name: 'Finished lately (10)' }))
    expect(document.querySelectorAll('li.atc-fin')).toHaveLength(10)
    expect(screen.queryByRole('navigation', { name: 'Finished runs pages' })).not.toBeInTheDocument()
  })

  it('renders every needs-you card and every problem card, never paged', async () => {
    await mount(
      Array.from({ length: 3 }, (_, i) => needsRow(i + 1)),
      [...Array.from({ length: 14 }, (_, i) => problemRow(i + 1)), ...Array.from({ length: 14 }, (_, i) => finishedRow(i + 1))],
    )
    await screen.findByRole('button', { name: 'Finished lately (14)' })
    expect(document.querySelectorAll('article.atc-card.atc-question')).toHaveLength(3)
    expect(document.querySelectorAll('article.atc-card.atc-prob')).toHaveLength(14)
    // paging belongs to the finished list alone: with the disclosure closed there is no pager at all
    expect(screen.queryByRole('navigation', { name: /pages$/ })).not.toBeInTheDocument()
  })
})
