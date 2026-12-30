/** ONE EVENT STREAM PER DOCUMENT, for the busy screens. A browser keeps six HTTP/1.1 connections per host and an open event stream pins one
 *  for the life of the page; fifteen hooks used to open a stream each, so a page that mounted several of them left no connection for an
 *  ordinary GET and looked hung (the live layout audit hit it on its 4th page). Here the whole app (`<App/>`, the real shell) is mounted at
 *  the two routes that mount the most subscribers, against exact-URL stubs and an inert EventSource that records every construction:
 *  exactly ONE, on exactly `/api/events`. Nothing opens a connection and nothing starts a run. */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT_ROUTE } from '../api/cliSetup'
import { tableFor } from '../test/liveFixtures'
import { bootServed, routeFetch, type Harness } from '../test/liveHarness'

// jsdom has no WebGL: the Three.js scenes are stood in for by empty boxes (their data is read by the screens' own text).
vi.mock('../three/nest/NestCanvas', () => ({ default: () => <div data-testid="scene" /> }))

const SHELL = ['/api/sections', '/api/departments', '/api/needs-you', '/api/heads-up', '/api/projects', '/api/engine/sandbox']
/** A page where a chat starts also asks whether a model is set up (D685), and Settings reads the setup group. */
const gate = (path: string): string[] => {
  const at = path.split('?')[0]
  return CHAT_ROUTE.test(at) || at === '/settings' ? ['/api/connectors/setup?refresh=true'] : []
}

const ROUTES = [
  {
    path: '/team/web-design',
    heading: 'Reading your request.',
    urls: [
      '/api/departments/web-design', '/api/departments/web-design/runs', '/api/state?dept=web-design&since=0', '/api/state?dept=web-design&since=6', '/api/map?dept=web-design', '/api/artifacts?dept=web-design',
      '/api/chats?node_id=web-design&include=archived&own=true', '/api/chats/cs_dept_web-design', '/api/chats/cs_dept_web-design/messages?after=0&limit=200', '/api/teams/web-design/agents',
    ],
  },
  {
    path: '/agent-org',
    heading: '1 team: 1 waits for you.',
    urls: ['/api/chart/standing', '/api/chart', '/api/chart/notes', '/api/chart/changes?limit=500&newest=true', '/api/chats?own=true', '/api/ops/usage?period=month&include_stub=0'],
  },
] as const

let harness: Harness | null = null
let unboot: (() => void) | null = null
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {}) // jsdom: "Not implemented"
})
afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
  harness?.restore()
  harness = null
  unboot?.()
  unboot = null
  vi.resetModules()
})

describe('the app opens ONE /api/events stream, however many hooks listen', () => {
  it.each(ROUTES.map((r) => [r.path, r] as const))('%s', async (_path, route) => {
    unboot = bootServed()
    harness = routeFetch(tableFor([...SHELL, ...gate(route.path), ...route.urls]))
    vi.resetModules()
    const { default: App } = await import('../App')
    render(
      <MemoryRouter initialEntries={[route.path]}>
        <App />
      </MemoryRouter>,
    )
    await screen.findByRole('heading', { level: 1, name: route.heading })
    // the reads that follow the first paint have landed, and so have the effects that subscribe (a late subscriber would be a second stream)
    await waitFor(() => expect(harness!.calls().length).toBeGreaterThanOrEqual(SHELL.length + route.urls.length))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150))
    })

    expect(harness.streams()).toEqual(['/api/events'])
    expect(harness.unmatched()).toEqual([])
  })
})
