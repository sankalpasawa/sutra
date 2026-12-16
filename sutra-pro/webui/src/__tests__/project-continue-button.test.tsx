/** D694: "Continue from where it stopped" on a project that stopped (ProjectHeader). It POSTs
 *  /api/projects/{id}/continue {} (sutra_app/orchestrator/api/projects.py) and reloads; a project that
 *  still runs or finished well shows no such button. fetch is stubbed: nothing reaches a server. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('../api/events', () => ({ subscribeEvents: () => vi.fn() }))

import { ProjectHeader } from '../screens/project/ProjectHeader'
import type { ProjectSnapshot, ProjectStatusWire } from '../api/project'

const PROJECT = 'prj_0a1b2c3d4e5f'

const snapshot = (status: ProjectStatusWire): ProjectSnapshot => ({
  project: { id: PROJECT, title: 'Build Pulse', status },
  nodes: [],
  edges: [],
  caps: {},
  spend: { usd: 59, calls: 120 },
  approvals: [],
  cards: [],
  system_cards: [],
  questions: [],
  request: 'Build Pulse',
  last_message_seq: 0,
})

let posts: { url: string; body: unknown }[]
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  posts = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    if ((init.method ?? 'GET') === 'POST') {
      posts.push({ url, body: init.body == null ? null : JSON.parse(String(init.body)) })
      return Promise.resolve(json(200, { id: PROJECT, title: 'Build Pulse', status: 'running' }))
    }
    if (url === '/api/needs-you') return Promise.resolve(json(200, []))
    return Promise.resolve(json(200, []))
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('Continue from where it stopped', () => {
  it('on a stopped project POSTs /continue {} and reloads', async () => {
    const reload = vi.fn()
    render(<MemoryRouter><ProjectHeader snapshot={snapshot('stopped')} reload={reload} /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Continue from where it stopped' }))
    await waitFor(() => expect(posts).toEqual([{ url: `/api/projects/${PROJECT}/continue`, body: {} }]))
  })

  it.each<ProjectStatusWire>(['running', 'done'])('is not offered on a project that is %s', async (status) => {
    render(<MemoryRouter><ProjectHeader snapshot={snapshot(status)} reload={vi.fn()} /></MemoryRouter>)
    await screen.findAllByRole('button')
    expect(screen.queryByRole('button', { name: 'Continue from where it stopped' })).toBeNull()
  })
})
