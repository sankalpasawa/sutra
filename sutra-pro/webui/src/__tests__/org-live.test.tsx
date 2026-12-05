import { render, screen, renderHook, waitFor, act } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MOCK_WORKFLOW } from '../api/graph'
import { WorkflowGraphPane } from '../components/graph/WorkflowGraphPane'
import { useTeamRules } from '../hooks/useTeamRules'
import { mockRules } from '../api/teamRules'

// LIVE path for the hooks (fetch stubbed below).
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('WorkflowGraphPane (jsdom has no WebGL: the 2D fallback)', () => {
  it('draws a box per node with a spoken aria-label and a Fit control', () => {
    render(<WorkflowGraphPane wire={MOCK_WORKFLOW} mode="graph" view="graph" selectedId={null} onSelect={() => {}} />)
    expect(screen.getByRole('button', { name: 'Fit' })).toBeInTheDocument()
    // the function node speaks its persona + state
    expect(screen.getByRole('button', { name: /Audit, Quality Reviewer, waiting on you\./ })).toBeInTheDocument()
  })
  it('the List view is the same nodes as a COLLAPSED tree: the root shows, the step under it only once something selects it', () => {
    const { rerender } = render(<WorkflowGraphPane wire={MOCK_WORKFLOW} mode="graph" view="list" selectedId={null} onSelect={() => {}} />)
    expect(screen.getByRole('tree')).toBeInTheDocument()
    expect(screen.getByText('Sutra Pro')).toBeInTheDocument()
    expect(screen.queryByText('Draft the landing copy')).toBeNull()
    rerender(<WorkflowGraphPane wire={MOCK_WORKFLOW} mode="graph" view="list" selectedId="growth-step-a" onSelect={() => {}} />)
    expect(screen.getByText('Draft the landing copy')).toBeInTheDocument()
  })
})

describe('useTeamRules', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('loads a team’s rules and saves an added line through the PUT', async () => {
    let put: { method: string; body: unknown } | null = null
    vi.stubGlobal('fetch', (_url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      if (method === 'PUT') put = { method, body: init.body ? JSON.parse(String(init.body)) : undefined }
      return Promise.resolve(json(200, mockRules('web')))
    })
    const { result } = renderHook(() => useTeamRules('web'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    act(() => result.current.add('Keep it short'))
    await waitFor(() => expect(put).not.toBeNull())
    expect(put!.method).toBe('PUT')
    expect((put!.body as { rules: Array<{ text: string }> }).rules.at(-1)?.text).toBe('Keep it short')
  })
})
