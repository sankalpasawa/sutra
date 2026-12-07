import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { MadeFiles } from '../screens/project/MadeFiles'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import { NOTHING_SCORED, docReads } from '../test/fixtures/teamNeighbours'
import type { Harness, RouteTable } from '../test/liveHarness'
import { PID, DEPT, projectPageRoutes } from '../test/fixtures/project/wire'

/* "What the team made" on the Files tab: the team's files under Documents, Code and Results, each row with who made it; closed on arrival; 12 to a page;
 * a click opens the file in the shared viewer. The owner's own context files stay in their own "Your files" tree. Exact URLs only. */

vi.mock('../three/StepFlowScene', () => ({ default: () => <div data-testid="step-flow-scene" /> }))

const MADE = `GET /api/artifacts?dept=${DEPT}`
const FILES = {
  deliverables: [
    { name: 'Product requirements', file: 'prd.md', form: 'document', workflows: ['W-3'], version: 2 },
    { name: 'High-level design', file: 'hld.md', form: 'document', workflows: ['W-4'], version: 1 },
    { name: 'Agent', file: 'agent.py', form: 'data', workflows: ['W-6', 'W-7', 'W-8', 'W-9', 'W-10'], version: null },
    { name: 'Digest', file: 'digest.csv', form: 'data', workflows: [], version: null },
  ],
  records: [{ name: 'Chat', file: 'chat.jsonl', form: 'data' }],
}

let h: Harness | null = null
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  const missed = h?.unmatched() ?? []
  h?.restore()
  h = null
  vi.restoreAllMocks()
  expect(missed).toEqual([])
})

function mount(table: RouteTable): void {
  h = routeFetch({ ...docReads(DEPT), ...table })
  render(<MadeFiles dept={DEPT} />)
}
const toggle = async (): Promise<HTMLElement> => {
  const b = await screen.findByRole('button', { name: /What the team made/ })
  return b
}

describe('What the team made', () => {
  it('is closed on arrival, reads the team’s files by their exact URL, and counts them on its header', async () => {
    mount({ [MADE]: FILES })
    const header = await toggle()
    await waitFor(() => expect(header).toHaveTextContent('4'))
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: /^Open / })).toBeNull()
    expect(h!.calls().map((c) => `${c.method} ${c.url}`).sort()).toEqual([`GET /api/artifacts?dept=${DEPT}`, `GET /api/audit-scores?dept=${DEPT}`])
  })

  it('opens onto Documents, Code and Results, each row naming who made it and its version (the records are not what the team made)', async () => {
    mount({ [MADE]: FILES })
    fireEvent.click(await toggle())
    expect((await screen.findAllByText(/^(Documents|Code|Results)$/)).map((e) => e.textContent)).toEqual(['Documents', 'Code', 'Results'])
    expect(screen.getByRole('button', { name: 'Open Product requirements' })).toHaveTextContent('W-3 · version 2')
    expect(screen.getByRole('button', { name: 'Open High-level design' })).toHaveTextContent('W-4 · version 1')
    expect(screen.getByRole('button', { name: 'Open Agent' })).toHaveTextContent('W-6, W-7, W-8 and 2 more')
    expect(screen.getByRole('button', { name: 'Open Digest' })).toHaveTextContent('digest.csv')
    expect(screen.queryByRole('button', { name: 'Open Chat' })).toBeNull()
  })

  it('pages 12 to a page', async () => {
    const many = { deliverables: Array.from({ length: 14 }, (_, i) => ({ name: `Doc ${i + 1}`, file: `d${i + 1}.md`, form: 'document', workflows: [], version: null })), records: [] }
    mount({ [MADE]: many })
    fireEvent.click(await toggle())
    await screen.findByRole('button', { name: 'Open Doc 1' })
    expect(screen.getAllByRole('button', { name: /^Open Doc/ })).toHaveLength(12)
    fireEvent.click(screen.getByRole('button', { name: /^Next/ }))
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Open Doc/ })).toHaveLength(2))
    expect(screen.getByRole('button', { name: 'Open Doc 14' })).toBeInTheDocument()
  })

  it('opens a file in the shared viewer, by the exact file URL', async () => {
    mount({ [MADE]: FILES, [`GET /api/artifact?name=prd.md&dept=${DEPT}`]: () => new Response('# The PRD\n\nThe problem in one paragraph.', { headers: { 'Content-Type': 'text/plain' } }) })
    fireEvent.click(await toggle())
    fireEvent.click(await screen.findByRole('button', { name: 'Open Product requirements' }))
    const dialog = await screen.findByRole('dialog', { name: 'Product requirements' })
    expect(await within(dialog).findByText('The problem in one paragraph.')).toBeInTheDocument()
  })

  it('says so when the team made nothing, and when the files cannot be read', async () => {
    mount({ [MADE]: { deliverables: [], records: [] } })
    fireEvent.click(await toggle())
    expect(await screen.findByText('The team has not made a file yet.')).toBeInTheDocument()
    cleanup()
    h!.restore()
    mount({ [MADE]: () => errorEnvelope(500, 'internal', 'the run folder is gone') })
    fireEvent.click(await toggle())
    expect(await screen.findByRole('alert')).toHaveTextContent('the run folder is gone')
  })
})

describe('the Files tab of the project page', () => {
  it('has "What the team made" and the cards of each step shut, and the owner’s own files under "Your files"', async () => {
    const { ProjectScreen } = await import('../screens/ProjectScreen')
    h = routeFetch({
      ...projectPageRoutes(),
      [MADE]: FILES,
      [`GET /api/audit-scores?dept=${DEPT}`]: NOTHING_SCORED,
      [`GET /api/teams/${DEPT}/instructions`]: { text: '', rev: 'r', updated_at: null, max_chars: 4000 },
      [`GET /api/teams/${DEPT}/memory`]: { enabled: true, entries: [], rev: 'r', max_entries: 30, entry_chars: 300 },
      [`GET /api/teams/${DEPT}/context`]: { off: false, mode: 'whole', sig: 's', chat_stable: '', chat_context: '', run_block: '', parts: [], files_used: [], files_total: 0, memory_on: true, sizes: { chat_stable: 0, chat_context: 0, run_block: 0 } },
    })
    render(
      <MemoryRouter initialEntries={[`/project/${PID}`]}>
        <Routes>
          <Route path="/project/:id" element={<ProjectScreen />} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('tab', { name: 'Files' }))
    const made = await screen.findByRole('button', { name: /What the team made/ })
    const steps = screen.getByRole('button', { name: /The agents of each step/ })
    expect(made).toHaveAttribute('aria-expanded', 'false')
    expect(steps).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('Your files')).toBeInTheDocument()
  })
})
