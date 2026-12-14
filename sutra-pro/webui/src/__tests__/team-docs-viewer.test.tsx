/** FEAT-DOCS in the served team page: the bar over an opened file (maker, check chip, version switch), the header line, the tests strip and the
 *  Tests view, and one centre tab per design document plus the Digest. The page is stubbed with the live harness: a URL not in a table is a
 *  failure, and every URL is asserted whole. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import state from '../test/fixtures/teamState.web-design.json'
import { TEAM_NEIGHBOURS } from '../test/fixtures/teamNeighbours'
import { routeFetch, type Harness, type RouteTable } from '../test/liveHarness'
import { TeamScreen } from '../screens/TeamScreen'
import teamCss from '../styles/team.css?raw'

const DEPT = { id: 'web-design', name: 'sutra-pulse', purpose: '', node_status: 'idle' }
const STATE = 'GET /api/state?dept=web-design&since=0'
const ARTS = 'GET /api/artifacts?dept=web-design'
const GROUPS = 'GET /api/artifacts/groups?dept=web-design'
const RECEIPTS = 'GET /api/artifact?name=receipts.jsonl&dept=web-design'
const SUMMARY = 'GET /api/artifact?name=summary.json&dept=web-design'
const ENDED = { ...state, status: 'waiting', outcome: 'Done: the three documents are written.' }

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})

function Where(): null {
  const l = useLocation()
  ;(globalThis as { __where?: string }).__where = l.pathname + l.search
  return null
}
const where = (): string => (globalThis as { __where?: string }).__where ?? ''
const urls = (): string[] => h!.calls().map((c) => `${c.method} ${c.url}`)
const text = (body: string, status = 200): Response => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } })

function boot(extra: RouteTable, path: string, st: object = ENDED): void {
  h = routeFetch({ ...TEAM_NEIGHBOURS, 'GET /api/departments/web-design': DEPT, [STATE]: st, ...extra })
  render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/team/:deptId" element={<TeamScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}

const doc = (id: string, tag: string, o: Record<string, unknown> = {}) => ({ id, kind: 'document', name: tag, file: null, doc_file: `${id}.md`, maker: 'Analyst', made_in: ['W-3'], docs: [], versions: [], ...o })
const groupsOf = (...rows: object[]) => ({ schema: 'artifacts-groups/1', main: 'prd', groups: [{ id: 'documents', label: 'Documents', rows }] })
const row = (id: string, name: string, o: Record<string, unknown> = {}) => ({ name, label: name, form: 'document', file: `${id}.md`, type: id, tag: id.toUpperCase(), version: null, time: '', workflows: [], ...o })
const line = (o: Record<string, unknown>): string =>
  JSON.stringify({ atom: 'W-3.a1', check: 'has a Problem heading', type: 'heading-present', target: 'Problem', expect: 1, actual: 1, pass: true, evidence: 'found', attempt: 1, by: 'code', ...o })
const rec = (o: Record<string, unknown> = {}) => ({
  schema: 'studio/1',
  name: 'Product requirements',
  method: [
    { sec: 's1', name: 'Problem', person: 'mira', st: 'done' },
    { sec: 's2', name: 'Users', person: 'mira', st: 'done' },
  ],
  output: { file: 'prd.md', version: 8 },
  check: { parts_done: 2, parts: 2, items_met: 5, items: 5, fixed: 0 },
  ...o,
})

const PRD = row('prd', 'Product requirements', { version: 8, time: '2026-11-30T19:01:00', workflows: ['W-3'] })
const PRD_GROUPS = groupsOf(
  doc('prd', 'PRD', {
    file: 'site/prd-v8.md',
    docs: [
      { label: 'v7', file: 'site/prd-v7.md', workflow: null },
      { label: 'v8', file: 'site/prd-v8.md', workflow: null },
    ],
  }),
)
const OPEN_PRD = 'GET /api/artifact?name=prd.md&dept=web-design'
const RECORD = 'GET /api/record?dept=web-design&art=Product%20requirements'

describe('the bar over an opened document (Files tab)', () => {
  const route = (r: Partial<Record<string, unknown>> = {}): RouteTable => ({
    [ARTS]: { deliverables: [PRD], records: [] },
    [GROUPS]: PRD_GROUPS,
    [SUMMARY]: () => text('', 404),
    [RECEIPTS]: () => text([line({}), line({ check: 'has a Users heading', target: 'Users' })].join('\n')),
    [RECORD]: rec(),
    [OPEN_PRD]: () => text('# Agent product requirements\n\n## Problem\n\nMail goes quiet.\n\n## Users\n\nThe lead.'),
    ...r,
  })

  it('shows the kind, the file, who made it, the check chip, and "Version 8 · when · Mira wrote it, Nora checked it" from the engine\'s own rows', async () => {
    boot(route(), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /Product requirements/ }))
    expect(await screen.findByText('Version 8 · 30 Nov 2026, 19:01 · Mira wrote it, Nora checked it')).toBeInTheDocument()
    const file = document.querySelector('.tr-file')!
    expect(within(file as HTMLElement).getByText('PRD')).toBeInTheDocument()
    expect(file.querySelector('.doc-name')!.textContent).toBe('prd.md')
    expect(file.querySelector('.doc-prov')!.textContent).toBe('W-3')
    expect(file.querySelector('.doc-chip')!.textContent).toBe('Passed · all 2 checks')
    expect(file.querySelector('.doc-chip')!.getAttribute('data-tone')).toBe('ok')
    expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe('/api/artifact?name=prd.md&dept=web-design')
    // the reads: the file list, the groups, the receipts (once: the Files tab hands them to the file), the record, the text
    expect(urls().filter((u) => u === RECEIPTS)).toHaveLength(1)
    expect(urls()).toContain(RECORD)
    expect(urls()).toContain(OPEN_PRD)
  })

  it('a check that still fails is flagged, not passed', async () => {
    boot(route({ [RECEIPTS]: () => text([line({}), line({ check: 'has Users', target: 'Users', pass: false })].join('\n')) }), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /Product requirements/ }))
    await waitFor(() => expect(document.querySelector('.doc-chip')?.textContent).toBe('Flagged · 1 of 2 checks failed'))
    expect(document.querySelector('.doc-chip')!.getAttribute('data-tone')).toBe('bad')
  })

  it('draws no chip, no maker line and no strip for what the run did not record (no receipts, no record)', async () => {
    boot(route({ [RECEIPTS]: () => text('', 404), [RECORD]: () => text('{"error":"no such part"}', 404) }), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /Product requirements/ }))
    await screen.findByRole('heading', { name: 'Agent product requirements' })
    expect(document.querySelector('.doc-chip')).toBeNull()
    expect(document.querySelector('.doc-strip')).toBeNull()
    // only the version and the time the file's own row holds
    expect(document.querySelector('.doc-meta')!.textContent).toBe('Version 8 · 30 Nov 2026, 19:01')
  })

  it('a version switch is there because the run kept v7 and v8; v7 opens the kept copy by its exact URL and says it is an earlier version', async () => {
    const V7 = 'GET /api/artifact?name=site%2Fprd-v7.md&dept=web-design'
    boot(route({ [V7]: () => text('# Agent product requirements\n\n## Problem\n\nThe old problem.\n\n## Users\n\nx') }), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /Product requirements/ }))
    const pick = (await screen.findByRole('combobox', { name: 'Version' })) as HTMLSelectElement
    expect([...pick.options].map((o) => [o.value, o.textContent])).toEqual([
      ['prd.md', 'v8 (current)'],
      ['site/prd-v7.md', 'v7'],
    ])
    expect(pick.value).toBe('prd.md')
    fireEvent.change(pick, { target: { value: 'site/prd-v7.md' } })
    expect(await screen.findByText('The old problem.')).toBeInTheDocument()
    expect(urls()).toContain(V7)
    expect(document.querySelector('.doc-meta')!.textContent).toBe('Version 7, an earlier version')
    // an earlier copy is not the one the checks ran on: no chip
    expect(document.querySelector('.doc-chip')).toBeNull()
    expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe('/api/artifact?name=site%2Fprd-v7.md&dept=web-design')
    fireEvent.change(pick, { target: { value: 'prd.md' } })
    expect(await screen.findByText('Mail goes quiet.')).toBeInTheDocument()
    expect(document.querySelector('.doc-chip')!.textContent).toBe('Passed · all 2 checks')
  })

  it('has no version switch when the run kept no earlier version (never an invented history)', async () => {
    boot(route({ [GROUPS]: groupsOf(doc('prd', 'PRD')) }), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /Product requirements/ }))
    await screen.findByRole('heading', { name: 'Agent product requirements' })
    expect(screen.queryByRole('combobox', { name: 'Version' })).toBeNull()
  })

  it('a Markdown document is read rendered or as its Markdown, with an outline', async () => {
    boot(route(), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /Product requirements/ }))
    await screen.findByRole('heading', { name: 'Problem' })
    expect(screen.getByRole('navigation', { name: 'On this page' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }))
    expect(document.querySelector('pre[data-raw]')!.textContent).toContain('## Problem')
  })
})

describe('code with its tests (Files tab)', () => {
  const AGENT = row('agent', 'agent.py', { form: 'code', file: 'out/agent.py', workflows: ['W-6'], version: null })
  const RUNS = [
    line({ atom: 'W-6.a1', type: 'grep-count', check: 'sorting handles forwarded replies', target: 'x', pass: false }),
    line({ atom: 'W-6.a1', type: 'grep-count', check: 'sorting handles forwarded replies', target: 'x', attempt: 2 }),
    line({ atom: 'W-10.a1', type: 'test-passed', check: 'the agent\'s tests pass', target: 'test_agent.py', evidence: 'python3 -m pytest test_agent.py exited 0 on a copy, without a sandbox (14 passed in 0.31s)' }),
  ].join('\n')
  const files = { deliverables: [AGENT], records: [] }
  const OPEN = 'GET /api/artifact?name=out%2Fagent.py&dept=web-design'
  const route = (r: Partial<Record<string, unknown>> = {}): RouteTable => ({
    [ARTS]: files,
    [GROUPS]: groupsOf(),
    [SUMMARY]: () => text('', 404),
    [RECEIPTS]: () => text(RUNS),
    'GET /api/record?dept=web-design&art=agent.py': () => text('', 404),
    [OPEN]: () => text('import os\n\nprint(1)\n'),
    ...r,
  })

  it('shows "Tests: 14 passed", "Made by W-6", "Fixed once: ..." and numbered lines; the file is made by W-6 and passed its checks', async () => {
    boot(route(), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /agent\.py/ }))
    const strip = await waitFor(() => {
      const el = document.querySelector('.doc-strip')
      if (!el) throw new Error('no strip yet')
      return el as HTMLElement
    })
    expect(strip.textContent).toContain('Tests: 14 passed')
    expect(strip.textContent).toContain('Made by W-6')
    expect(strip.textContent).toContain('Fixed once: sorting handles forwarded replies')
    expect(document.querySelector('.tr-gutter')!.textContent).toBe('1\n2\n3')
    expect(document.querySelector('.doc-badge')!.textContent).toBe('PY')
  })

  it('lists the Tests in the Files tab, and the Tests view has a row for each run with its result and where code ran it', async () => {
    boot(route(), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /^Tests/ }))
    expect(await screen.findByText('14 tests, all passed. Run by code on a copy of the folder, not by the one that built it.')).toBeInTheDocument()
    const rows = screen.getByRole('list', { name: 'The tests that ran' }).querySelectorAll('li')
    expect(rows).toHaveLength(1)
    expect(rows[0].getAttribute('data-result')).toBe('pass')
    expect(rows[0].textContent).toContain("the agent's tests pass")
    expect(rows[0].textContent).toContain('test_agent.py')
    expect(rows[0].textContent).toContain('Passed: python3 -m pytest test_agent.py exited 0 on a copy, without a sandbox (14 passed in 0.31s)')
    fireEvent.click(screen.getByRole('button', { name: 'All files' }))
    expect(await screen.findByRole('button', { name: /agent\.py/ })).toBeInTheDocument()
  })

  it('"See the tests" on the strip opens the same view', async () => {
    boot(route(), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /agent\.py/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'See the tests' }))
    expect(await screen.findByText(/14 tests, all passed/)).toBeInTheDocument()
  })

  it('a failed test shows as failed in the view', async () => {
    boot(route({ [RECEIPTS]: () => text(line({ atom: 'W-10.a1', type: 'test-passed', check: 'tests pass', target: 't.py', pass: false, evidence: 'x exited 1 on a copy (2 failed, 12 passed in 1s)' })) }), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /^Tests/ }))
    expect(await screen.findByText(/2 of 14 tests failed/)).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'The tests that ran' }).querySelector('li')!.getAttribute('data-result')).toBe('fail')
  })

  it('no test data, no strip and no Tests row', async () => {
    boot(route({ [RECEIPTS]: () => text(line({ atom: 'W-6.a1', type: 'grep-count', target: 'x' })) }), '/team/web-design?tab=files')
    fireEvent.click(await screen.findByRole('button', { name: /agent\.py/ }))
    await screen.findByText(/print\(1\)/)
    expect(document.querySelector('.doc-strip')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'All files' }))
    await screen.findByRole('button', { name: /agent\.py/ })
    expect(screen.queryByRole('button', { name: /^Tests/ })).toBeNull()
  })
})

describe('one tab per design document, and a Digest', () => {
  const HLD = row('hld', 'High-level design')
  const GROUPS3 = groupsOf(doc('prd', 'PRD'), doc('hld', 'HLD'), doc('lld', 'LLD'))
  const SUM = { run: 'r1', status: 'done', outcome: 'Done: the three documents are written.', brief: 'Build an agent', verification: { passed: 9, failed: 0, escalated: 0, could_not_run: 1, checks_run: 10 }, necessary_conditions: { met: 4, total: 4, warnings: 0, list: [] }, audits: [{ cycle: 1, version: 1, all_pass: true, verdicts: [{}, {}] }], site_versions: 2 }
  const route = (r: Partial<Record<string, unknown>> = {}): RouteTable => ({
    [ARTS]: { deliverables: [PRD, HLD], records: [] },
    [GROUPS]: GROUPS3,
    [SUMMARY]: () => text(JSON.stringify(SUM)),
    [RECEIPTS]: () => text('', 404),
    [RECORD]: () => text('', 404),
    'GET /api/record?dept=web-design&art=High-level%20design': () => text('', 404),
    [OPEN_PRD]: () => text('# The PRD\n\nWhat we build.'),
    'GET /api/artifact?name=hld.md&dept=web-design': () => text('# The HLD\n\nHow it fits.'),
    ...r,
  })
  const tabs = (): string[] => within(screen.getByRole('tablist', { name: 'What the team made' })).getAllByRole('tab').map((t) => t.textContent ?? '')

  it('the strip is Result, PRD, HLD, LLD, Digest, Files, How it was made, Map, in that order, once the run is read', async () => {
    boot(route(), '/team/web-design')
    await waitFor(() => expect(tabs()).toEqual(['Result', 'PRD', 'HLD', 'LLD', 'Digest', 'Files', 'How it was made', 'Map']))
    expect(urls().filter((u) => u === GROUPS)).toHaveLength(1)
    expect(urls().filter((u) => u === SUMMARY)).toHaveLength(1)
  })

  it('opens the document in the tab (its exact URL) and writes ?tab=doc-prd; a second tab opens the other document', async () => {
    boot(route(), '/team/web-design')
    fireEvent.click(await screen.findByRole('tab', { name: 'PRD' }))
    expect(await screen.findByRole('heading', { name: 'The PRD' })).toBeInTheDocument()
    expect(where()).toBe('/team/web-design?tab=doc-prd')
    expect(screen.getByRole('tab', { name: 'PRD' })).toHaveAttribute('aria-selected', 'true')
    expect(urls()).toContain(OPEN_PRD)
    fireEvent.click(screen.getByRole('tab', { name: 'HLD' }))
    expect(await screen.findByRole('heading', { name: 'The HLD' })).toBeInTheDocument()
    expect(where()).toBe('/team/web-design?tab=doc-hld')
  })

  it('a document tab opened by its address, with the bar of the document', async () => {
    boot(route(), '/team/web-design?tab=doc-prd')
    expect(await screen.findByRole('heading', { name: 'The PRD' })).toBeInTheDocument()
    expect(document.querySelector('.doc-name')!.textContent).toBe('prd.md')
    expect(document.querySelector('.doc-meta')!.textContent).toBe('Version 8 · 30 Nov 2026, 19:01')
  })

  it('the Digest tab says how the run ended, from summary.json', async () => {
    boot(route(), '/team/web-design?tab=digest')
    expect(await screen.findByText('Done: the three documents are written.')).toBeInTheDocument()
    const facts = screen.getByRole('list', { name: 'The run in numbers' })
    expect(facts.textContent).toContain('10checks run by code9 passed, 1 could not run')
    expect(facts.textContent).toContain('4 of 4necessary conditions met')
    expect(facts.textContent).toContain('1audit round')
    expect(facts.textContent).toContain('2versions kept')
    expect(screen.getByRole('button', { name: /Audit rounds/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('a run that made no document has no document tabs and no Digest (the summary is a 404)', async () => {
    boot(route({ [GROUPS]: groupsOf(), [SUMMARY]: () => text('', 404) }), '/team/web-design')
    await waitFor(() => expect(urls()).toContain(SUMMARY))
    await waitFor(() => expect(tabs()).toEqual(['Result', 'Files', 'How it was made', 'Map']))
  })

  it('a run that is still going has no Digest and does not ask for the summary', async () => {
    boot(route({ [SUMMARY]: undefined as never }), '/team/web-design', state)
    await waitFor(() => expect(tabs()).toEqual(['Result', 'PRD', 'HLD', 'LLD', 'Files', 'How it was made', 'Map']))
    expect(urls()).not.toContain(SUMMARY)
  })

  it('a tab for a document the run does not have opens How it was made, not a blank page', async () => {
    boot(route(), '/team/web-design?tab=doc-nope')
    await waitFor(() => expect(tabs()).toContain('PRD'))
    expect(screen.getByRole('tab', { name: 'How it was made' })).toHaveAttribute('aria-selected', 'true')
  })

  it('the strip wraps instead of cutting a tab off', () => {
    const css = teamCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')
    expect(/\.team-tabs \{[^}]*flex-wrap: wrap/.test(css)).toBe(true)
  })
})

describe('a record (Proof and records) is not a deliverable', () => {
  it('opens with the bar and its Download, and reads no record of its own (/api/record answers for deliverables only)', async () => {
    const REC = { name: 'Audit record', label: 'Audit record', form: 'data', file: 'audits.json', type: 'audits', version: null, time: '', workflows: [] }
    boot(
      {
        [ARTS]: { deliverables: [], records: [REC] },
        [GROUPS]: groupsOf(),
        [SUMMARY]: () => text('', 404),
        [RECEIPTS]: () => text('', 404),
        'GET /api/artifact?name=audits.json&dept=web-design': () => text('[]'),
      },
      '/team/web-design?tab=files',
    )
    fireEvent.click(await screen.findByRole('button', { name: /Proof and records/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Audit record/ }))
    await waitFor(() => expect(document.querySelector('.doc-name')?.textContent).toBe('audits.json'))
    await screen.findByText('[]')
    expect(urls().some((u) => u.startsWith('GET /api/record'))).toBe(false)
    expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe('/api/artifact?name=audits.json&dept=web-design')
  })
})
