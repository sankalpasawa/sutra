/** The server of the app stops answering: the frame says so and since when, asks by itself, and is quiet again with the first answer. */
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api/client'
import { answered } from '../api/reach'
import { Silence } from '../components/shell/Silence'

let up = true
const asked: string[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 30, 14, 5, 0))
  up = true
  asked.length = 0
  vi.stubGlobal('fetch', (url: string) => {
    asked.push(url)
    return up ? Promise.resolve(new Response('{}', { status: url === '/api/health' ? 200 : 404 })) : Promise.reject(new TypeError('Failed to fetch'))
  })
})
afterEach(() => {
  cleanup()
  answered()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
const read = (): Promise<unknown> => act(() => api.get('/api/state').catch(() => undefined))
const wait = (ms: number): Promise<unknown> => act(() => vi.advanceTimersByTimeAsync(ms))

describe('a server that does not answer', () => {
  it('one request that got lost says nothing', async () => {
    render(<Silence />)
    up = false
    await read()
    up = true
    await wait(20_000)
    expect(screen.queryByRole('status')).toBeNull()
    expect(asked).toEqual(['/api/state', '/api/health'])
  })

  it('after five seconds the frame says since when, goes on asking, and is quiet again with the first answer', async () => {
    render(<Silence />)
    up = false
    await read()
    await wait(4000)
    expect(screen.queryByRole('status')).toBeNull()
    await wait(3000)
    expect(screen.getByRole('status')).toHaveTextContent('Sutra Pro has not answered since 14:05. What you see is from before that. It goes on trying.')
    await wait(600_000)
    expect(screen.getByRole('status')).toHaveTextContent('since 14:05')
    expect(asked.length).toBeGreaterThan(150)
    up = true
    await wait(3000)
    expect(screen.queryByRole('status')).toBeNull()
    const sofar = asked.length
    await wait(60_000)
    expect(asked).toHaveLength(sofar)
  })

  it('an answer that says no is an answer', async () => {
    render(<Silence />)
    await read()
    await wait(20_000)
    expect(asked).toEqual(['/api/state'])
  })
})
