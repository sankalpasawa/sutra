/** Mount the Raw AI chat screen "as served" against the live harness: the boot block is written (so `LIVE` is true with no `vi.mock`),
 *  `fetch` and `EventSource` are the harness's, and the module graph is fresh so the real config / client read that boot block.
 *  The tests of /raw share it, with the wire rows they all build. Test-only.
 *
 *  `closeRaw()` belongs in `afterEach`: it puts the real `fetch` back and removes the boot block. */
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { bootServed, routeFetch } from './liveHarness'
import type { Harness, RouteTable } from './liveHarness'

let open: { h: Harness; unboot: () => void } | null = null

/** `entry` is the address inside the router (`/raw`, `/raw?team=web&run=r1`); `extra` is drawn beside the screen (a link a test follows). */
export async function openRaw(table: RouteTable, entry = '/raw', extra: ReactNode = null): Promise<Harness> {
  const unboot = bootServed()
  const h = routeFetch(table)
  open = { h, unboot }
  vi.resetModules()
  const { RawChatScreen } = await import('../screens/RawChatScreen')
  render(
    <MemoryRouter initialEntries={[entry]}>
      {extra}
      <RawChatScreen />
    </MemoryRouter>,
  )
  return h
}

export function closeRaw(): void {
  if (!open) return
  open.h.restore()
  open.unboot()
  open = null
  vi.resetModules()
}

/** One row of GET /api/calls (rawchat.row_of, sutra_app/engine/rawchat.py:38-65). */
export function callRow(id: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    t: '10:14',
    seconds: 2,
    fn: 'identity',
    step: 1,
    cycle: 0,
    model: 'claude-sonnet',
    usd: 0.02,
    tokens: { input: 1200, output: 90 },
    prompt_preview: `prompt ${id}`,
    reply_preview: `reply ${id}`,
    ...over,
  }
}

/** The whole record GET /api/call answers (j2.call_record). */
export function fullCall(id: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...callRow(id),
    system: 'You are Asha.',
    prompt: 'Ask asha for the next step',
    raw: 'Asha says: done',
    reply: { ok: true },
    ...over,
  }
}

/** The envelope GET /api/calls answers. */
export function callsPage(
  rows: Record<string, unknown>[],
  o: { total?: number; matched?: number; offset?: number; limit?: number; q?: string; live?: boolean; run?: string } = {},
): Record<string, unknown> {
  return {
    total: o.total ?? rows.length,
    matched: o.matched ?? o.total ?? rows.length,
    offset: o.offset ?? 0,
    limit: o.limit ?? 50,
    q: o.q ?? '',
    calls: rows,
    run: o.run ?? 'r1',
    mode: 'live',
    live: o.live ?? false,
  }
}
