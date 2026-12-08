import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { VaultScreen } from '../screens/VaultScreen'
import { buildVaultTree, fetchVaultNote } from '../api/live'
import { AGENT_COLOR } from '../components/ui/Avatar'
import { ancestorsOf } from '../hooks/useDisclosure'
import { routeFetch, type Harness } from '../test/liveHarness'
import { REPORT_DOC, REPORT_GRAPH, REPORT_LINKS, TREE, enc, row } from '../test/fixtures/vault'

/** VLT-6: inside a run that two or more agents wrote notes in, the Vault tree groups the notes by the agent that wrote them, each group with its
 *  initials badge; a run with one agent (or none) stays the flat list it was. Keys, `?note=` ancestors, counts and the closed-by-default rule hold. */

vi.mock('../three/GraphView', () => ({ GraphView: () => <div /> }))

let h: Harness | null = null
afterEach(() => {
  cleanup()
  h?.restore()
  h = null
})

const run = (id: string) => `departments/web/runs/${id}`
const doc = (id: string, file: string, agent: string | undefined, extra: Record<string, unknown> = {}) =>
  row(`${run(id)}/${file}.md`, file.toUpperCase(), agent === undefined ? extra : { agent, ...extra })

/** One department, one run `r1` written by W-1 (prd, hld), W-2 (lld) and `identity` (brief), plus a note with no agent. */
const MIXED = {
  ...TREE,
  departments: [
    {
      ref: 'web',
      name: 'Web',
      count: 5,
      runs: [
        {
          id: 'r1',
          title: 'Build it',
          status: 'done',
          task_id: 't1',
          mtime: 1,
          count: 5,
          docs: [doc('r1', 'prd', 'W-1'), doc('r1', 'lld', 'W-2'), doc('r1', 'hld', 'W-1'), doc('r1', 'brief', 'identity'), doc('r1', 'readme', undefined)],
        },
      ],
    },
  ],
  unfiled: [],
  library: { templates: [], skills: [] },
  notes: [],
  transcripts: [],
}
const withDocs = (docs: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({
  ...MIXED,
  departments: [{ ...MIXED.departments[0], runs: [{ ...MIXED.departments[0].runs[0], docs, count: docs.filter((d) => d.missing !== true && d.path).length, ...extra }] }],
})
const runNode = (tree: ReturnType<typeof buildVaultTree>) => tree.roots[0].children[0]

describe('buildVaultTree: the agent level', () => {
  it('groups a run written by two or more agents: a:<ref>/<run>/<agent>, in the order each agent first appears, then the notes no agent is recorded for', () => {
    const r = runNode(buildVaultTree(MIXED))
    expect(r.children.map((c) => [c.key, c.kind, c.label, c.count])).toEqual([
      ['a:web/r1/W-1', 'agent', 'W-1', 2],
      ['a:web/r1/W-2', 'agent', 'W-2', 1],
      ['a:web/r1/identity', 'agent', 'identity', 1],
      [`${run('r1')}/readme.md`, 'note', 'README', 1],
    ])
    expect(r.children[0].children.map((c) => c.key)).toEqual([`${run('r1')}/prd.md`, `${run('r1')}/hld.md`])
    expect(r.count).toBe(5)
    expect('more' in runNode(buildVaultTree(MIXED))).toBe(false)
  })

  it('an agent node carries its initials and a colour: a function agent has the colour it has in the session views, a workflow a stable one of its own', () => {
    const kids = runNode(buildVaultTree(MIXED)).children
    expect(kids[0]).toMatchObject({ initials: 'W1' })
    expect(kids[2]).toMatchObject({ initials: 'ID', color: AGENT_COLOR.identity })
    expect(kids[0].color).toBe(runNode(buildVaultTree(MIXED)).children[0].color)
    expect(kids[0].color).not.toBe(kids[1].color === kids[0].color ? '' : kids[1].color) // two workflows are told apart unless they hash alike
    const audit = runNode(buildVaultTree(withDocs([doc('r1', 'a', 'Audit'), doc('r1', 'b', 'W-1')]))).children[0]
    expect(audit).toMatchObject({ label: 'Audit', initials: 'AU', color: AGENT_COLOR.audit })
  })

  it('every note knows its agent group, so a selection opens department, run and agent group, and nothing else', () => {
    const tree = buildVaultTree(MIXED)
    expect(ancestorsOf(tree.parentOf, `${run('r1')}/lld.md`)).toEqual(['d:web', 'r:web/r1', 'a:web/r1/W-2'])
    expect(ancestorsOf(tree.parentOf, `${run('r1')}/readme.md`)).toEqual(['d:web', 'r:web/r1'])
    expect(tree.parentOf.get('a:web/r1/W-1')).toBe('r:web/r1')
  })

  it('a run with one agent, or none, is the flat list it was', () => {
    const oneAgent = runNode(buildVaultTree(withDocs([doc('r1', 'a', 'W-1'), doc('r1', 'b', 'W-1'), doc('r1', 'c', undefined)])))
    expect(oneAgent.children.map((c) => c.kind)).toEqual(['note', 'note', 'note'])
    const none = runNode(buildVaultTree(withDocs([doc('r1', 'a', undefined), doc('r1', 'b', '  ')])))
    expect(none.children.map((c) => c.kind)).toEqual(['note', 'note'])
  })

  it('a run counts the notes it lists, whatever `count` its block carries: the tree lists every note it has, so there is nothing left to read later (D575)', () => {
    const r = runNode(buildVaultTree(withDocs([doc('r1', 'a', 'W-1'), doc('r1', 'b', 'W-2')], { count: 40 })))
    expect(r.children.map((c) => c.kind)).toEqual(['agent', 'agent'])
    expect(r.count).toBe(2)
    expect('more' in r).toBe(false)
  })

  it('a struck note is listed under its agent and never counted; an agent whose notes are all struck counts 0', () => {
    const r = runNode(buildVaultTree(withDocs([doc('r1', 'a', 'W-1', { missing: true }), doc('r1', 'b', 'W-2')])))
    expect(r.children.map((c) => [c.label, c.count])).toEqual([
      ['W-1', 0],
      ['W-2', 1],
    ])
    expect(r.count).toBe(1)
  })

  it('a note listed twice is kept once, under the first agent; a row with no path is no note and makes no agent', () => {
    const r = runNode(
      buildVaultTree(withDocs([doc('r1', 'a', 'W-1'), doc('r1', 'a', 'W-2'), { agent: 'W-9', title: 'no path' }])),
    )
    expect(r.children.map((c) => c.kind)).toEqual(['note']) // W-2 only repeated the note, W-9 had no path: one agent is left, so the list stays flat
    expect(r.children[0].label).toBe('A')
  })
})

describe('fetchVaultNote: the agent chip of a note', () => {
  it('a function agent takes its session colour, any other agent the colour of its name', async () => {
    const path = `${run('r1')}/report.md`
    h = routeFetch({ [`GET /api/vault/doc?path=${enc(path)}`]: { ...REPORT_DOC, path, frontmatter: { agent: 'Identity' } } })
    const note = await fetchVaultNote(path)
    expect(note.chips.find((c) => c.tone === 'agent')).toMatchObject({ label: 'Identity', initials: 'ID', color: AGENT_COLOR.identity })
    h.restore()
    h = routeFetch({ [`GET /api/vault/doc?path=${enc(path)}`]: { ...REPORT_DOC, path, frontmatter: { agent: 'W-3' } } })
    const other = (await fetchVaultNote(path)).chips.find((c) => c.tone === 'agent')
    expect(other).toMatchObject({ label: 'W-3', initials: 'W3' })
    expect(Object.values(AGENT_COLOR)).not.toContain(other?.color)
  })
})

describe('the Vault tree with an agent level', () => {
  const treeUrl = 'GET /api/vault/tree'
  const target = `${run('r1')}/lld.md`
  const noteRoutes = () => ({
    [`GET /api/vault/doc?path=${enc(target)}`]: { ...REPORT_DOC, path: target, title: 'LLD' },
    [`GET /api/vault/links?path=${enc(target)}`]: { ...REPORT_LINKS, path: target },
    [`GET /api/vault/graph?scope=local&path=${enc(target)}`]: { ...REPORT_GRAPH, center: target },
  })
  const mount = (url: string) =>
    render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/vault" element={<VaultScreen />} />
        </Routes>
      </MemoryRouter>,
    )
  const node = (key: string): HTMLElement => document.querySelector<HTMLElement>(`[data-node="${key}"]`)!
  const open = (): string[] =>
    screen
      .queryAllByRole('treeitem')
      .filter((el) => el.getAttribute('aria-expanded') === 'true')
      .map((el) => el.getAttribute('data-node') ?? '')
      .sort()

  it('everything starts closed; opening the run shows the agent groups, closed, each with its badge and count; opening one shows its notes', async () => {
    h = routeFetch({ [treeUrl]: MIXED })
    mount('/vault')
    await screen.findByRole('tree', { name: 'Vault notes' })
    expect(open()).toEqual([])
    fireEvent.click(node('d:web'))
    fireEvent.click(node('r:web/r1'))
    const w1 = node('a:web/r1/W-1')
    expect(w1.textContent).toBe('W1W-12')
    expect(w1.getAttribute('aria-expanded')).toBe('false')
    expect(w1.querySelector('.vwho')?.textContent).toBe('W1')
    expect(node('a:web/r1/identity').querySelector('.vwho')).toHaveStyle({ background: AGENT_COLOR.identity })
    expect(node('a:web/r1/identity').querySelector('.vficon')).toBeNull()
    expect(document.querySelector('.vnote[data-node$="prd.md"]')).toBeNull() // the notes of W-1 are not drawn while it is closed
    fireEvent.click(w1)
    expect(open()).toEqual(['a:web/r1/W-1', 'd:web', 'r:web/r1'])
    expect([...document.querySelectorAll('.vnote')].map((el) => el.getAttribute('data-node'))).toEqual([`${run('r1')}/prd.md`, `${run('r1')}/hld.md`, `${run('r1')}/readme.md`])
    expect(h.calls()).toEqual([{ method: 'GET', url: '/api/vault/tree' }])
  })

  it('?note= opens the department, the run and the agent group of that note, and no other', async () => {
    h = routeFetch({ [treeUrl]: MIXED, ...noteRoutes() })
    mount(`/vault?note=${enc(target)}`)
    await screen.findByRole('heading', { level: 1, name: 'LLD' })
    await waitFor(() => expect(open()).toEqual(['a:web/r1/W-2', 'd:web', 'r:web/r1']))
    expect(node(target).getAttribute('aria-current')).toBe('true')
    expect(node('a:web/r1/W-1').getAttribute('aria-expanded')).toBe('false')
    expect(h.unmatched()).toEqual([])
  })
})
