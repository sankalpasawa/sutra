/** The set-up of Claude Code or Codex while it runs: what it says when the server is lost under it. */
import { act, renderHook } from '@testing-library/react'
import { POLL_MS, useCliSetup } from '../hooks/useCliSetup'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

const RUNS = { ready: false, providers: { claude: { label: 'Claude Code', job: { id: 'j1', provider: 'claude', state: 'running', steps: [] } } } }
let h: Harness
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  h.restore()
})
const turns = (n: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(n * POLL_MS)))

it('goes on after a lost read, gives up after four in a row, and says what to press', async () => {
  let lost = false
  h = routeFetch({ 'GET /api/connectors/setup?refresh=true': RUNS, 'GET /api/connectors/setup': () => (lost ? errorEnvelope(500, 'internal', 'x') : RUNS) })
  const { result } = renderHook(() => useCliSetup())
  await turns(1)
  expect(result.current.running).toBe(true)
  lost = true
  await turns(3)
  expect(result.current).toMatchObject({ running: true, note: '' })
  await turns(1)
  expect(result.current.running).toBe(false)
  expect(result.current.note).toBe('The app lost sight of the set-up. Open the menu of the model and press “Look for it again”.')
  const asked = h.calls().length
  await turns(5)
  expect(h.calls()).toHaveLength(asked)
})
