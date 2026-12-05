import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import type { ReactElement } from 'react'

const cfg = vi.hoisted(() => ({ live: true }))
vi.mock('../api/config', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api/config')>()
  return {
    ...real,
    get LIVE() {
      return cfg.live
    },
  }
})

import type { TeamAgent } from '../api/chat'
import { AgentSession } from '../components/session/AgentSession'
import { AgentSessionPanel } from '../components/session/AgentSessionPanel'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { GOLDEN, GOLDEN_SID, tailUrl } from '../test/sessionKit'

let h: Harness | null = null
let errors: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  cfg.live = true
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
  const said = errors.mock.calls.map((c) => c.map(String).join(' '))
  errors.mockRestore()
  expect(said).toEqual([])
})

const AGENT: TeamAgent = {
  agent: 'writer',
  label: 'Writer',
  kind: 'step',
  title: 'Write the page',
  session_id: GOLDEN_SID,
  node_id: 'n-writer',
  run_id: 'run-1',
  task_id: 't-1',
  state: 'running',
  live: false,
  status: 'active',
  own: null,
  effective: { provider: 'claude', model: 'sonnet', effort: 'high' },
  usage: { calls: 12, usd: 1.234, tokens_in: 12_345, tokens_out: 987, by_purpose: {} },
  last_at: '2026-12-01T10:00:12.000Z',
}

/** A page with an opener: the panel opens from the button and must give focus back to it. */
function Host(): ReactElement {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open Writer
      </button>
      {open && <AgentSessionPanel agent={AGENT} onClose={() => setOpen(false)} />}
    </>
  )
}

async function openPanel() {
  h = routeFetch({ [tailUrl(GOLDEN_SID)]: GOLDEN })
  const utils = render(<Host />)
  const opener = screen.getByRole('button', { name: 'Open Writer' })
  opener.focus()
  fireEvent.click(opener)
  await screen.findByText('I will read the page first.')
  return { ...utils, opener }
}

describe('AgentSessionPanel', () => {
  it('is a dialog: the facts of the agent row on the left, its session on the right', async () => {
    await openPanel()
    const dialog = screen.getByRole('dialog', { name: 'Writer session' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    const facts = Object.fromEntries(Array.from(dialog.querySelectorAll('.as-fact')).map((f) => [f.querySelector('dt')?.textContent, f.querySelector('dd')?.textContent]))
    expect(facts).toMatchObject({
      Role: 'Step',
      State: 'running',
      Model: 'claude · sonnet · high',
      Calls: '12',
      Tokens: '12k in / 987 out',
      Cost: '$1.23',
    })
    expect(dialog.querySelector('.as-dialog-main .agent-session')).toHaveClass('as-panel')
    expect(h!.calls()).toEqual([{ method: 'GET', url: '/api/chats/cs_00000000000a/transcript?limit=100' }])
  })

  it('a fact the row does not have is a dash, never a made-up figure', async () => {
    h = routeFetch({ [tailUrl(GOLDEN_SID)]: GOLDEN })
    render(<AgentSessionPanel agent={{ ...AGENT, effective: {}, usage: { calls: 0, usd: null as unknown as number, tokens_in: null as unknown as number, tokens_out: null as unknown as number, by_purpose: {} }, last_at: null }} onClose={() => {}} />)
    await screen.findByText('I will read the page first.')
    const dd = (label: string): string | null | undefined =>
      Array.from(document.querySelectorAll('.as-fact')).find((f) => f.querySelector('dt')?.textContent === label)?.querySelector('dd')?.textContent
    expect(dd('Model')).toBe('–')
    expect(dd('Tokens')).toBe('–')
    expect(dd('Cost')).toBe('–')
    expect(dd('Last active')).toBe('–')
    expect(dd('Calls')).toBe('0')
  })

  it('Esc closes it and focus goes back to the button that opened it', async () => {
    const { opener } = await openPanel()
    const dialog = screen.getByRole('dialog')
    expect(dialog.contains(document.activeElement)).toBe(true) // focus moved in
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('the close button of the header closes it too', async () => {
    const { opener } = await openPanel()
    fireEvent.click(screen.getByRole('button', { name: 'Close the session' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('Tab stays inside: from the last control it wraps to the first, and Shift+Tab the other way', async () => {
    await openPanel()
    const dialog = screen.getByRole('dialog')
    const focusables = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'))
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    first.focus()
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('focus order: the mode switch comes first, then the rest of the header, then the list', async () => {
    await openPanel()
    const dialog = screen.getByRole('dialog')
    const order = Array.from(dialog.querySelectorAll<HTMLElement>('button, [tabindex="0"]')).map((el) => el.getAttribute('aria-label') ?? el.textContent)
    expect(order.slice(0, 4)).toEqual(['Conversation', 'Raw', 'Open in Claude Code: copy the command that resumes this session', 'Close the session'])
    expect(order[4]).toBe('Conversation') // the scrolling region (aria-label) comes after the header
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Conversation' }))
  })

  it('a click on the backdrop closes it; a click inside does not', async () => {
    await openPanel()
    fireEvent.mouseDown(screen.getByRole('dialog'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.mouseDown(document.querySelector('.as-overlay') as HTMLElement)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('AgentSession refresh and the host', () => {
  it('a session that is not live has a Refresh button; it reads newer events with after= exactly', async () => {
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: GOLDEN,
      [`GET /api/chats/${GOLDEN_SID}/transcript?after=${GOLDEN.next_after}&limit=100`]: { ...GOLDEN, events: [] },
    })
    render(<AgentSession sessionId={GOLDEN_SID} />)
    await screen.findByText('I will read the page first.')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => expect(h!.calls()).toHaveLength(2))
    expect(h!.calls()[1].url).toBe(`/api/chats/${GOLDEN_SID}/transcript?after=34922&limit=100`)
    expect(h!.unmatched()).toEqual([])
  })

  it('bumping refreshKey reads now, with the same exact URL', async () => {
    h = routeFetch({
      [tailUrl(GOLDEN_SID)]: GOLDEN,
      [`GET /api/chats/${GOLDEN_SID}/transcript?after=${GOLDEN.next_after}&limit=100`]: { ...GOLDEN, events: [] },
    })
    const { rerender } = render(<AgentSession sessionId={GOLDEN_SID} refreshKey={1} />)
    await screen.findByText('I will read the page first.')
    rerender(<AgentSession sessionId={GOLDEN_SID} refreshKey={2} />)
    await waitFor(() => expect(h!.calls()).toHaveLength(2))
    expect(h!.calls()[1].url).toBe(`/api/chats/${GOLDEN_SID}/transcript?after=34922&limit=100`)
  })
})
