import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { fetchWorked } from '../api/runPanels'
import { useWorked } from '../hooks/useTeamRun'

vi.mock('../api/runPanels', async (real) => ({ ...(await real<object>()), fetchWorked: vi.fn() }))

it('the clock of a run counts on while the team works, keeps its number until the end is counted, and never adds the time it waited for you', async () => {
  const asked: Array<(seconds: number) => void> = []
  vi.mocked(fetchWorked).mockImplementation(() => new Promise((give) => void asked.push(give)))
  const start = Date.now() / 1000
  const { result, rerender } = renderHook(({ kind, now }) => useWorked('web', 'j2-1', kind, kind === 'working', now), { initialProps: { kind: 'working', now: start } })
  expect(result.current).toBeNull()
  await act(async () => asked[0]!(5))
  rerender({ kind: 'working', now: start + 70 })
  expect(Math.round(result.current!)).toBe(75)
  rerender({ kind: 'ready', now: start + 70 })
  expect(Math.round(result.current!)).toBe(75)
  await act(async () => asked[1]!(82))
  expect(result.current).toBe(82)
  rerender({ kind: 'working', now: start + 3600 })
  expect(result.current).toBe(82)
})
