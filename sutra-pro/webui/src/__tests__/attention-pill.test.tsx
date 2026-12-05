import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../components/shell/Sidebar'

// The served app's path: the attention pill must come from the live /api/needs-you
// count, never a hardcoded number, and must be hidden when nothing waits.
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

const needsYou = (n: number): unknown[] =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i}`, kind: 'question', dept: 'inbox', text: 'A question', session_id: 'cs_dept_inbox' }))

function stub(rows: unknown[]): ReturnType<typeof vi.fn> {
  const f = vi.fn((url: string) =>
    Promise.resolve(
      new Response(JSON.stringify(url.startsWith('/api/needs-you') ? rows : []), {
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
      const el = document.querySelector('.navrow .badge-anchor .badge-dot')
      if (!el) throw new Error('no badge yet')
      return el
    })
    expect(badge).toHaveTextContent('3')
    expect(badge).toHaveAttribute('aria-label', '3 waiting')
    expect(f.mock.calls.some((c) => String(c[0]).startsWith('/api/needs-you'))).toBe(true)
  })

  it('shows no pill when nothing waits (never a sample number)', async () => {
    stub(needsYou(0))
    render(
      <MemoryRouter>
        <Sidebar />
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Attention')).toBeInTheDocument())
    expect(document.querySelector('.navrow .badge-dot')).toBeNull()
  })
})
