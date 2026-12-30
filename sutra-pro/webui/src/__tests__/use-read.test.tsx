/** The one hook that the panels read with: what is shown is never replaced by something older, by a failure, or by the words of another subject. */
import { act, renderHook } from '@testing-library/react'
import { useRead } from '../hooks/useRead'

/** One answer that comes when the test says so. */
const asked: Array<{ yes: (data: string) => Promise<void>; no: () => Promise<void> }> = []
const fetcher = (): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    asked.push({ yes: (data) => act(async () => resolve(data)), no: () => act(async () => reject(new Error('gone'))) })
  })
const open = (key = 'a', of = '') => renderHook((p: { key: string; of: string }) => useRead(fetcher, p.key, p.of), { initialProps: { key, of } })
beforeEach(() => void (asked.length = 0))

it('waits, then shows the answer', async () => {
  const { result } = open()
  expect(result.current.read).toEqual({ status: 'loading' })
  await asked[0]!.yes('one')
  expect(result.current.read).toEqual({ status: 'ready', data: 'one' })
})

it('keeps what is shown until the new answer is here, and a late answer never takes the place of a newer one', async () => {
  const { result, rerender } = open('a')
  await asked[0]!.yes('one')
  rerender({ key: 'b', of: '' })
  rerender({ key: 'c', of: '' })
  expect(result.current.read).toEqual({ status: 'ready', data: 'one' })
  await asked[2]!.yes('three')
  await asked[1]!.yes('two')
  expect(result.current.read).toEqual({ status: 'ready', data: 'three' })
})

it('a refresh that fails keeps what is shown', async () => {
  const { result } = open()
  await asked[0]!.yes('one')
  act(() => result.current.again())
  await asked[1]!.no()
  expect(result.current.read).toEqual({ status: 'ready', data: 'one' })
})

it('a first read that fails says so, and "again" waits and reads once more', async () => {
  const { result } = open()
  await asked[0]!.no()
  expect(result.current.read.status).toBe('failed')
  act(() => result.current.again())
  expect(result.current.read).toEqual({ status: 'loading' })
  await asked[1]!.yes('one')
  expect(result.current.read).toEqual({ status: 'ready', data: 'one' })
})

it('without a fetcher it waits, and asks as soon as there is something to ask', async () => {
  const { result, rerender } = renderHook((p: { team: string }) => useRead(p.team ? fetcher : null, p.team, p.team), { initialProps: { team: '' } })
  expect(asked).toHaveLength(0)
  expect(result.current.read).toEqual({ status: 'loading' })
  rerender({ team: 'web' })
  await asked[0]!.yes('one')
  expect(result.current.read).toEqual({ status: 'ready', data: 'one' })
})

it('another subject begins with nothing, and its failure does not bring back the words of the one before', async () => {
  const { result, rerender } = open('a', 'team 1')
  await asked[0]!.yes('one')
  rerender({ key: 'b', of: 'team 2' })
  expect(result.current.read).toEqual({ status: 'loading' })
  await asked[1]!.no()
  expect(result.current.read.status).toBe('failed')
})
