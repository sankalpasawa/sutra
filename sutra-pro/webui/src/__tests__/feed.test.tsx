/** hooks/feed.ts: one list for the whole page. A burst of news is one read; what the page itself asks for does not wait. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { ApiError } from '../api/client'
import { COALESCE_MS, createFeed } from '../hooks/feed'
import type { Feed } from '../hooks/feed'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

let net: Harness
/** The reads that were asked for: each is answered by hand, so that they can come back in any order. */
let out: Array<{ yes: (rows: string[]) => void; no: (e: unknown) => void }>
let feed: Feed<string>
beforeEach(() => {
  net = routeFetch({})
  out = []
  feed = createFeed<string>({ read: () => new Promise((yes, no) => out.push({ yes, no })), events: ['node.updated'] })
})
afterEach(() => {
  vi.useRealTimers()
  net.restore()
})
const answer = (i: number, ...rows: string[]): Promise<void> => act(async () => out[i]!.yes(rows))
const wait = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const news = (): void => act(() => net.emit('node.updated', {}))

async function opened(): Promise<ReturnType<typeof renderHook<ReturnType<Feed<string>['use']>, unknown>>> {
  vi.useFakeTimers()
  const page = renderHook(() => feed.use())
  await answer(0, 'one')
  return page
}

it('ten pieces of news within a second are two or three reads, each after its pause', async () => {
  const { result } = await opened()
  for (let i = 0; i < 10; i++) {
    news()
    await wait(100)
    if (out.length > 1) await answer(out.length - 1, `at ${i}`)
  }
  await wait(COALESCE_MS)
  await answer(out.length - 1, 'last')
  expect(out.length - 1).toBeLessThanOrEqual(3)
  expect(result.current.rows).toEqual(['last'])
})

it('a read that the page asks for goes out at once, and takes along the news that waits', async () => {
  await opened()
  news()
  expect(out).toHaveLength(1)
  act(() => feed.reload())
  expect(out).toHaveLength(2)
  await answer(1, 'two')
  await wait(COALESCE_MS * 2)
  expect(out).toHaveLength(2)
})

it('a row that was answered leaves at once, and an older answer does not bring it back', async () => {
  const { result } = await opened()
  act(() => feed.reload())
  act(() => feed.drop((r) => r === 'one'))
  expect(result.current.rows).toEqual([])
  await answer(1, 'one')
  expect(result.current.rows).toEqual([])
  await answer(2, 'two')
  expect(result.current.rows).toEqual(['two'])
})

it('news while a read is out is read after it, so no older answer comes last', async () => {
  const { result } = await opened()
  act(() => feed.reload())
  news()
  await wait(COALESCE_MS)
  expect(out).toHaveLength(2)
  await answer(1, 'two')
  expect(out).toHaveLength(3)
  await answer(2, 'three')
  expect(result.current.rows).toEqual(['three'])
})

it('nothing is read any more once nothing shows it, and a page that comes back while the first read is out waits for that one', async () => {
  const page = await opened()
  news()
  page.unmount()
  await wait(COALESCE_MS * 2)
  expect(out).toHaveLength(1)
  const again = renderHook(() => feed.use())
  again.unmount()
  const third = renderHook(() => feed.use())
  expect(out).toHaveLength(2)
  await answer(1, 'back')
  expect(third.result.current).toMatchObject({ status: 'ready', rows: ['back'] })
  await wait(COALESCE_MS * 2)
  expect(out).toHaveLength(2)
})

it('only a first read can fail; a later one keeps what is shown', async () => {
  const { result } = renderHook(() => feed.use())
  await act(async () => out[0]!.no(new ApiError(500, 'internal', 'down')))
  expect(result.current).toMatchObject({ status: 'error', error: { status: 500 } })
  act(() => feed.reload())
  await answer(1, 'one')
  act(() => feed.reload())
  await act(async () => out[2]!.no(new Error('gone')))
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', rows: ['one'] }))
})
