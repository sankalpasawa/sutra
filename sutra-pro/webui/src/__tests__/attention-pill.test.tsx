import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'
import { keepLetBe } from '../lib/letBe'

// The served app's path: the attention pill must come from the live /api/needs-you
// count, never a hardcoded number, and must be hidden when nothing waits.

const needsYou = (n: number): unknown[] =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, kind: 'question', dept: 'inbox', text: 'A question', session_id: 'cs_dept_inbox' }))

function stub(rows: unknown[], heads: unknown[] = []): ReturnType<typeof vi.fn> {
  const f = vi.fn((url: string) =>
    Promise.resolve(
      new Response(JSON.stringify(url.startsWith('/api/needs-you') ? rows : url.startsWith('/api/heads-up') ? heads : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  )
  vi.stubGlobal('fetch', f)
  return f
}

describe('the sidebar attention pill', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the live /api/needs-you count', async () => {
    const f = stub(needsYou(3))
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    )
    const badge = await waitFor(() => {
      const el = document.querySelector('.navrow .k-ct.ask')
      if (!el) throw new Error('no badge yet')
      return el
    })
    expect(badge).toHaveTextContent('3')
    expect(badge).toHaveAttribute('aria-label', '3 waiting')
    expect(f.mock.calls.some((c) => String(c[0]).startsWith('/api/needs-you'))).toBe(true)
  })

  it('counts what a team had asked when the app was closed, until it is put aside', async () => {
    const row = (n: number, over = {}): unknown => ({ kind: 'problem', task_id: `t${n}`, outcome: 'the app was closed while it ran', asked: 'Which one?', retry: true, ...over })
    stub(needsYou(1), [row(1), row(2), row(3, { asked: '' }), row(4, { outcome: 'the test failed' }), row(5, { retry: false })])
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    )
    const badge = (): string => document.querySelector('.navrow .k-ct.ask')?.textContent ?? ''
    await waitFor(() => expect(badge()).toBe('3'))
    act(() => keepLetBe(new Set(['t1'])))
    expect(badge()).toBe('2')
    keepLetBe(new Set())
  })

  it('shows no pill when nothing waits (never a sample number)', async () => {
    stub(needsYou(0))
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Attention')).toBeInTheDocument())
    expect(document.querySelector('.navrow .k-ct.ask')).toBeNull()
  })
})
