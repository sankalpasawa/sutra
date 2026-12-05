/** useAttachments: a picked file is `ready` only with the id the server stored it under; a refusal is an error chip that
 *  holds the send; "Add to project" is a real POST. Nothing is ready on a synthetic id. Every call is the exact-URL harness. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { useAttachments } from '../hooks/useAttachments'

let h: Harness
afterEach(() => {
  h?.restore()
  expect(h?.unmatched() ?? []).toEqual([])
})

const fileOf = (name: string, text: string): File => {
  const f = new File([text], name, { type: 'text/plain' })
  // jsdom's File has no arrayBuffer(); the app reads the bytes with it for the upload body
  Object.defineProperty(f, 'arrayBuffer', { value: async () => new TextEncoder().encode(text).buffer })
  return f
}
const REF = { id: 'b'.repeat(64), name: 'notes.txt', kind: 'text', size: 5 }

describe('useAttachments', () => {
  it('uploads to the picked team’s store: uploading first, then ready with the SERVER id, carried as {id, name}', async () => {
    h = routeFetch({ 'POST /api/teams/web/attachments': REF })
    const { result } = renderHook(() => useAttachments('web'))
    act(() => result.current.addFiles([fileOf('notes.txt', 'hello')]))
    expect(result.current.files[0]).toMatchObject({ name: 'notes.txt', status: 'uploading' })
    expect(result.current.blocked()).toMatch(/still uploading/)

    await waitFor(() => expect(result.current.files[0].status).toBe('ready'))
    expect(result.current.files[0].id).toBe(REF.id)
    expect(result.current.refs()).toEqual([{ id: REF.id, name: 'notes.txt' }])
    expect(result.current.blocked()).toBe('')
    expect(h.calls()).toEqual([{ method: 'POST', url: '/api/teams/web/attachments', body: { name: 'notes.txt', content_b64: 'aGVsbG8=' } }])
  })

  it('with no project the file goes to the org chat store', async () => {
    h = routeFetch({ 'POST /api/chats/cs_org/attachments': REF })
    const { result } = renderHook(() => useAttachments(''))
    act(() => result.current.addFiles([fileOf('notes.txt', 'hello')]))
    await waitFor(() => expect(result.current.files[0].status).toBe('ready'))
    expect(h.calls().map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/chats/cs_org/attachments'])
  })

  it('a refused upload is an error chip that holds the send, and carries nothing', async () => {
    h = routeFetch({ 'POST /api/teams/web/attachments': () => errorEnvelope(409, 'busy', 'busy') })
    const { result } = renderHook(() => useAttachments('web'))
    act(() => result.current.addFiles([fileOf('notes.txt', 'hello')]))
    await waitFor(() => expect(result.current.files[0].status).toBe('error'))
    expect(result.current.refs()).toEqual([])
    expect(result.current.blocked()).toMatch(/could not be attached/)
  })

  it('a file over 20 MB is refused locally and never sent', () => {
    h = routeFetch({})
    const { result } = renderHook(() => useAttachments('web'))
    const big = new File(['x'], 'huge.bin')
    Object.defineProperty(big, 'size', { value: 21 * 1024 * 1024 })
    act(() => result.current.addFiles([big]))
    expect(result.current.files[0]).toMatchObject({ status: 'error', error: 'This file is larger than the 20 MB limit.' })
    expect(h.calls()).toEqual([])
  })

  it('"Add to project" POSTs the promote route and marks the chip only when the server accepted', async () => {
    h = routeFetch({
      'POST /api/teams/web/attachments': REF,
      'POST /api/teams/web/files/promote': { id: 'f1', name: 'notes.txt' },
    })
    const { result } = renderHook(() => useAttachments('web'))
    act(() => result.current.addFiles([fileOf('notes.txt', 'hello')]))
    await waitFor(() => expect(result.current.files[0].status).toBe('ready'))
    const key = result.current.files[0].key
    expect(result.current.files[0].inProject).toBeUndefined()
    act(() => result.current.promote(key))
    await waitFor(() => expect(result.current.files[0].inProject).toBe(true))
    expect(h.calls()[1]).toEqual({ method: 'POST', url: '/api/teams/web/files/promote', body: { attachment_id: REF.id, name: 'notes.txt' } })
  })

  it('a refused promote leaves the chip out of the project and says why', async () => {
    h = routeFetch({
      'POST /api/teams/web/attachments': REF,
      'POST /api/teams/web/files/promote': () => errorEnvelope(403, 'forbidden', 'The project is closed.'),
    })
    const { result } = renderHook(() => useAttachments('web'))
    act(() => result.current.addFiles([fileOf('notes.txt', 'hello')]))
    await waitFor(() => expect(result.current.files[0].status).toBe('ready'))
    act(() => result.current.promote(result.current.files[0].key))
    await waitFor(() => expect(result.current.files[0].error).toBe('The project is closed.'))
    expect(result.current.files[0].inProject).toBeUndefined()
  })
})
