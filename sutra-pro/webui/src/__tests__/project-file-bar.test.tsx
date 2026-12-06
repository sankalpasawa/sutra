/** FEAT-DOCS on the project page: a project file opened from the Files tab has the same bar as a team's file (its kind, its name, when it was
 *  added, its facts) and its Markdown reads rendered or as source. A file the owner added was not made or checked by the team, so no chip. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FileView } from '../screens/project/FileView'
import type { ProjectContextState } from '../hooks/useProjectContext'
import { routeFetch, type Harness } from '../test/liveHarness'

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})

const FILE = { id: 'f1', name: 'brief.md', group: 'documents' as const, meta: 'text · 1.2 KB · 40 characters' }
const CTX_ROW = { id: 'f1', name: 'brief.md', kind: 'text', size: 1200, chars: 40, enabled: true, addedAt: '2026-12-01T10:30:00Z', referenceOnly: false }
const state = { status: 'ready', dept: 'pulse', data: { files: { files: [CTX_ROW] } } } as unknown as ProjectContextState

describe('a project file\'s bar', () => {
  it('shows its kind, name, when it was added and its own facts, with Close; the text reads rendered, or as Markdown', async () => {
    h = routeFetch({
      'GET /api/teams/pulse/files/f1/content': { id: 'f1', name: 'brief.md', kind: 'text', size: 1200, text: '# Brief\n\nBuild an agent.', chars: 24, truncated: false, max_bytes: 1000000 },
    })
    const onClose = vi.fn()
    const { container } = render(<FileView file={FILE} state={state} dept="pulse" onClose={onClose} reload={() => {}} />)
    expect(await screen.findByRole('heading', { name: 'Brief' })).toBeInTheDocument()
    expect(container.querySelector('.doc-badge')!.textContent).toBe('MD')
    expect(container.querySelector('.doc-name')!.textContent).toBe('brief.md')
    expect(container.querySelector('.doc-prov')!.textContent).toBe('Added 1 Dec 2026, 10:30')
    expect(container.querySelector('.doc-meta')!.textContent).toBe('text · 1.2 KB · 40 characters')
    expect(container.querySelector('.doc-chip')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }))
    expect(container.querySelector('pre[data-raw]')!.textContent).toBe('# Brief\n\nBuild an agent.')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
