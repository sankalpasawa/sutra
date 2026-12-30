/** The whole app on recorded answers: how often it asks the server the same thing when a page opens, and when news comes. */
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../App'
import { COALESCE_MS } from '../hooks/feed'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { startReads } from '../test/startKit'

let net: Harness
beforeEach(() => void (net = routeFetch(startReads({ 'GET /api/projects': [], 'GET /api/work?limit=25': { items: [], next: null }, 'GET /api/work/count': { count: 0 }, 'GET /api/work/tags': [] }))))
afterEach(() => net.restore())

/** The page at `path`, when it asks for nothing more. */
async function open(path: string): Promise<void> {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
  await screen.findByRole('main')
  await rest()
}
async function rest(): Promise<void> {
  for (let seen = -1; seen !== net.calls().length; ) {
    seen = net.calls().length
    await act(() => new Promise<void>((done) => setTimeout(done, COALESCE_MS + 100)))
  }
}
const asked = (from = 0): Record<string, number> => {
  const n: Record<string, number> = {}
  for (const c of net.calls().slice(from)) n[`${c.method} ${c.url}`] = (n[`${c.method} ${c.url}`] ?? 0) + 1
  return n
}

it.each(['/', '/new'])('%s asks for each thing once when it opens', async (path) => {
  await open(path)
  const reads = asked()
  expect(reads['GET /api/engine/settings']).toBe(1)
  expect(Object.entries(reads).filter(([, n]) => n > 1)).toEqual([])
})

it('one change of a team is one read of each list, and ten within a second are few', async () => {
  await open('/')
  let from = net.calls().length
  act(() => net.emit('node.updated', { id: 'p2' }))
  await rest()
  const one = asked(from)
  expect(one['GET /api/departments']).toBe(1)
  expect(Object.entries(one).filter(([, n]) => n > 1)).toEqual([])

  from = net.calls().length
  for (let i = 0; i < 10; i++) {
    act(() => net.emit('node.updated', { id: 'p2' }))
    await act(() => new Promise<void>((done) => setTimeout(done, 90)))
  }
  await rest()
  for (const [read, n] of Object.entries(asked(from))) expect(n, read).toBeLessThanOrEqual(3)
})
