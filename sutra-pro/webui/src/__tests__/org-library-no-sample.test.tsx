/** The shared library has ONE runtime path, the network (D540): a read that fails shows an honest error, never a sample. Every URL below is
 *  exact (`routeFetch` throws on any other). */
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useSharedLibrary } from '../hooks/useSharedLibrary'
import { errorEnvelope, routeFetch, type Harness, type RouteTable } from '../test/liveHarness'

let net: Harness | null = null
const serve = (table: RouteTable): Harness => {
  net = routeFetch(table)
  return net
}
const asked = (h: Harness): string[] => h.calls().map((c) => `${c.method} ${c.url}`)

afterEach(() => {
  cleanup()
  net?.restore()
  net = null
})

const DOWN = (): Response => errorEnvelope(500, 'internal', 'down')

describe('useSharedLibrary reads only the network', () => {
  it('useSharedLibrary: loading first (no sample repo), the error state when the read fails', async () => {
    const h = serve({ 'GET /api/shared-library?dept=web': DOWN })
    const { result } = renderHook(() => useSharedLibrary('web'))
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(asked(h)).toEqual(['GET /api/shared-library?dept=web'])
  })
})
