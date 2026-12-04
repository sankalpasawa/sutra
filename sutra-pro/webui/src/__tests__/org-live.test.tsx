import { render, screen, renderHook, waitFor, act } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MOCK_WORKFLOW } from '../api/graph'
import { WorkflowGraph } from '../three/WorkflowGraph'
import { useOrgTeams } from '../hooks/useOrgTeams'
import { useTeamRules } from '../hooks/useTeamRules'
import { MOCK_DEPARTMENTS, MOCK_NEEDS } from '../api/orgTeams'
import { mockRules } from '../api/teamRules'

// LIVE path for the hooks (fetch stubbed below).
vi.mock('../api/config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/config')>()), LIVE: true }))

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('WorkflowGraph (SVG)', () => {
  it('draws a box per node with a spoken aria-label and a Fit control', () => {
    render(<WorkflowGraph wire={MOCK_WORKFLOW} mode="graph" view="graph" selectedId={null} onSelect={() => {}} />)
    expect(screen.getByRole('button', { name: 'Fit' })).toBeInTheDocument()
    // the function node speaks its persona + state
    expect(screen.getByRole('button', { name: /Audit, Quality Reviewer, waiting on you\./ })).toBeInTheDocument()
  })
  it('the List view shows the same nodes as a tree of rows', () => {
    render(<WorkflowGraph wire={MOCK_WORKFLOW} mode="graph" view="list" selectedId={null} onSelect={() => {}} />)
    expect(screen.getByRole('tree')).toBeInTheDocument()
    expect(screen.getByText('Draft the landing copy')).toBeInTheDocument()
  })
})

describe('useOrgTeams', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('fills the team cards from the live reads', async () => {
    vi.stubGlobal('fetch', (url: string) => {
      const path = String(url).split('?')[0]
      if (path === '/api/departments') return Promise.resolve(json(200, MOCK_DEPARTMENTS))
      if (path === '/api/needs-you') return Promise.resolve(json(200, MOCK_NEEDS))
      return Promise.resolve(json(500, {}))
    })
    const { result } = renderHook(() => useOrgTeams())
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.teams[0].name).toBe('Growth')
  })
  it('shows the honest empty state on a failed first load — never the sample teams', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(json(500, { error: { code: 'x', message: 'down' } })))
    const { result } = renderHook(() => useOrgTeams())
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.teams).toEqual([])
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
