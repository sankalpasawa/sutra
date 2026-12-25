import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { libraryRoute } from '../lib/routes'
import { libraryEntry } from '../screens/library/libraryParams'
import { changeWords, mapTemplateDetail } from '../api/templateDetail'
import { shareRefOf } from '../screens/library/TemplateDetail'
import { wireTemplateDetail } from '../test/fixtures/library'
import { errorEnvelope } from '../test/liveHarness'
import { back, mountLibrary, teardownLibrary, trail, where } from '../test/libraryKit'

/** D805: one template's page. Opened by `?tab=templates&entry=<name>@<version>[&family=]` (a card, a run's "Template:" link, a step's Library row);
 *  every word below comes from the made-up `wireTemplateDetail` answer. */

afterEach(teardownLibrary)

const NAME = 'Test Pulse · Research R-1'
const AT = (v: number, family = '') => `GET /api/vault/template?entry=${encodeURIComponent(`${NAME}@${v}`)}${family ? `&family=${encodeURIComponent(family)}` : ''}`
const open = (v = 3, extra = '') => `${libraryRoute({ tab: 'templates', entry: libraryEntry(NAME, v) })}${extra}`
const table = (name: string): HTMLElement => screen.getByRole('heading', { level: 3, name }).parentElement?.querySelector('table') as HTMLElement
const rows = (name: string): string[][] =>
  Array.from(table(name).querySelectorAll('tbody tr')).map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => (td.textContent ?? '').replace(/\s+/g, ' ').trim()))

describe('D880: a template a run made can be shared from its own page', () => {
  const CHECK = 'POST /api/shared-library/share/check?dept=web'
  const seen = { ok: true, kind: 'template', name: NAME, version: 1, digest: 'd1', files: [{ path: 'spec.json', bytes: 10 }], left_out: [], findings: [], refusal: '', already: null }

  it('the button asks nothing until it is pressed, then checks exactly this template and version for the team whose run made it', async () => {
    const { net } = await mountLibrary(open(), { [AT(3)]: wireTemplateDetail(), [CHECK]: seen })
    const button = await screen.findByRole('button', { name: 'Share to shared library' })
    expect(net.calls().map((c) => c.method)).toEqual(['GET'])
    fireEvent.click(button)
    await waitFor(() => expect(net.calls().some((c) => c.method === 'POST')).toBe(true))
    const post = net.calls().find((c) => c.method === 'POST')
    expect(post?.url).toBe('/api/shared-library/share/check?dept=web')
    expect(post?.body).toEqual({ kind: 'template', artifact: 'goal', section: 'work', slug: 'test-pulse-r1', version: 3 })
    expect(screen.getByRole('group', { name: 'Share' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide share' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('a template that ships with Sutra, or whose family is not a library folder, has no Share button', async () => {
    expect(shareRefOf({ ...mapTemplateDetail(wireTemplateDetail()), origin: 'base' })).toBeNull()
    expect(shareRefOf({ ...mapTemplateDetail(wireTemplateDetail()), family: 'generic/goal' })).toBeNull()
    expect(shareRefOf(mapTemplateDetail(wireTemplateDetail()))).toEqual({ kind: 'template', artifact: 'goal', section: 'work', slug: 'test-pulse-r1', version: 3 })
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail({ origin: 'base', maker: null }) })
    await screen.findByRole('heading', { level: 2, name: NAME })
    expect(screen.queryByRole('button', { name: 'Share to shared library' })).toBeNull()
  })
})

describe('the page says what the template is', () => {
  it('asks for exactly that template, and draws the header, the summary line and who made it', async () => {
    const { net } = await mountLibrary(open(), { [AT(3)]: wireTemplateDetail() })
    expect(await screen.findByRole('heading', { level: 2, name: NAME })).toBeInTheDocument()
    expect(net.calls()).toEqual([{ method: 'GET', url: `/api/vault/template?entry=${encodeURIComponent(`${NAME}@3`)}` }])
    const head = document.querySelector('.tpl-head') as HTMLElement
    expect(within(head).getByText('Goal')).toHaveClass('pill')
    expect(within(head).getByText('Made by an agent')).toHaveClass('origin-badge')
    expect(within(head).getByRole('combobox', { name: 'Version' })).toHaveValue('3')
    expect(within(head).getAllByRole('option').map((o) => o.textContent)).toEqual(['v3 (latest)', 'v2', 'v1'])
    expect(within(head).getByText('latest')).toBeInTheDocument()
    expect(within(head).getByRole('link', { name: 'Goal/1 · Work' })).toHaveAttribute('href', '/library?tab=templates&entry=GOAL+generic+template')
    expect(within(head).getByText('3 fields · 2 rules · used 1 time in 1 run · last used 2026-12-01')).toBeInTheDocument()
    expect(head).toHaveTextContent('Made by run j2-20261213-090000-made, workflow W-6, on 2026-12-13.')
    expect(within(head).getByRole('link', { name: 'j2-20261213-090000-made' })).toHaveAttribute('href', '/team/web?run=j2-20261213-090000-made&tab=how')
  })

  it('fields: required in words, nested fields indented under their object (and said so to a screen reader), allowed values', async () => {
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail() })
    await screen.findByRole('heading', { level: 2, name: NAME })
    expect(rows('Fields')).toEqual([
      ['rows', 'list[Row]', 'required', 'any', 'one row a sender'],
      ['↳ inside the field above: sender', 'string', 'required', 'any', 'who sent it'],
      ['↳ inside the field above: kind', 'string', 'optional', 'note, bill', 'what it is'],
    ])
    const cells = table('Fields').querySelectorAll<HTMLElement>('tbody tr td:first-child')
    expect([cells[0].style.paddingLeft, cells[1].style.paddingLeft]).toEqual(['12px', '32px'])
  })

  it('rules: in plain words, the fields each checks, and whether the generic or this template gave it', async () => {
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail() })
    await screen.findByRole('heading', { level: 2, name: NAME })
    expect(rows('Rules')).toEqual([
      ['the output says what it is for', 'purpose', 'the generic template'],
      ['rows are given', 'rows', 'this template'],
    ])
  })

  it('how it is used: date, run link, workflow, the action in words, the full reason, too few facts, outputs to the Files tab, the checks in words', async () => {
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail() })
    await screen.findByRole('heading', { level: 2, name: NAME })
    const [r] = Array.from(table('How it’s used').querySelectorAll('tbody tr'))
    const cell = (i: number) => r.querySelectorAll('td')[i] as HTMLElement
    expect(cell(0)).toHaveTextContent('2026-12-01')
    expect(within(cell(1)).getByRole('link', { name: 'j2-20261201-100000-1' })).toHaveAttribute('href', '/team/web?run=j2-20261201-100000-1&tab=how')
    expect(cell(1)).toHaveTextContent('W-6 · Read the test mail')
    expect(within(cell(2)).getByText('Reused')).toHaveClass('pill')
    expect(cell(2)).toHaveTextContent('v3')
    expect(cell(3)).toHaveTextContent('no new fields or rules: the made-up extend adds nothing')
    expect(cell(3)).toHaveTextContent('The need had 2 facts; a sure match needs 3, so the template was chosen, not matched.')
    expect(within(cell(4)).getByRole('link', { name: 'digest.py' })).toHaveAttribute('href', '/team/web?file=digest.py&run=j2-20261201-100000-1&tab=files')
    expect(within(cell(4)).queryByRole('link', { name: /gone\.md/ })).toBeNull()
    expect(cell(4)).toHaveTextContent('gone.md (no longer there)')
    expect(cell(5)).toHaveTextContent('Passed its checks')
  })

  it('D819: says when to use it, who chose it for a run, the pick code refused and why, and the fact words that let its fields through', async () => {
    const base = (wireTemplateDetail().uses as Record<string, unknown>[])[0]
    const use = {
      ...base,
      chosen_by: 'adaptation',
      pick_rejected: [{ template: 'Other@1', why: 'Other@1 was made for Test Other, not Test Pulse' }],
      shape_fit: [
        { field: 'rows', by: 'need field', words: [] },
        { field: 'thread_count', by: 'fact word', words: ['thread'] },
        { field: 'mailbox_rows', by: 'cited fact', words: [], fact: 'Show one line per test mail' },
        { field: 'test_file', by: 'declared output', words: [], output: 'digest/test_digest.py' },
      ],
    }
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail({ use_when: 'a digest of one test mailbox', role: 'developer', uses: [use] }) })
    await screen.findByRole('heading', { level: 2, name: NAME })
    expect(document.querySelector('.tpl-head')).toHaveTextContent('Use when: a digest of one test mailbox · Role: developer')
    const why = table('How it’s used').querySelectorAll('tbody tr td')[3] as HTMLElement
    expect(why).toHaveTextContent('Chosen by Adaptation')
    expect(why).toHaveTextContent('Refused: Other@1 was made for Test Other, not Test Pulse')
    expect(why).toHaveTextContent('Fits: rows (asked for), thread_count (the facts say thread), mailbox_rows (Adaptation cited: “Show one line per test mail”), test_file (the workflow makes digest/test_digest.py)')
  })

  it('D819: a use code made new says so, and a use from before the choice shows none of it', async () => {
    const base = (wireTemplateDetail().uses as Record<string, unknown>[])[0]
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail({ uses: [{ ...base, chosen_by: 'code' }, { ...base, workflow: 'W-7' }] }) })
    await screen.findByRole('heading', { level: 2, name: NAME })
    const [first, second] = Array.from(table('How it’s used').querySelectorAll('tbody tr')).map((tr) => tr.querySelectorAll('td')[3] as HTMLElement)
    expect(first).toHaveTextContent('Made new by code: the Library had no template of this business for this part')
    expect(second).not.toHaveTextContent(/Chosen by|Made new by code|Refused|Fits:/)
    expect(document.querySelector('.tpl-head')).not.toHaveTextContent('Use when:')
  })

  it('each action has its own word, never a colour alone', async () => {
    const use = (wireTemplateDetail().uses as Record<string, unknown>[])[0]
    const uses = ['created', 'reused', 'extended', 'generic', 'later-word'].map((action, i) => ({ ...use, action, run: `j2-2026120${i}-1`, checks: ['passed', 'failed', 'not finished', 'not recorded', 'x'][i] }))
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail({ uses, uses_total: 5 }) })
    await screen.findByRole('heading', { level: 2, name: NAME })
    const chips = Array.from(table('How it’s used').querySelectorAll('tbody tr td:nth-child(3) .pill')).map((c) => c.textContent)
    expect(chips).toEqual(['Made new', 'Reused', 'Extended', 'Generic', 'Not recorded'])
    expect(rows('How it’s used').map((r) => r[5])).toEqual(['Passed its checks', 'Failed its checks', 'Not finished', 'Not recorded', 'Not recorded'])
  })

  it('a run this computer no longer lists is named, not linked', async () => {
    const use = (wireTemplateDetail().uses as Record<string, unknown>[])[0]
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail({ uses: [{ ...use, team: null }] }) })
    await screen.findByRole('heading', { level: 2, name: NAME })
    expect(within(table('How it’s used')).queryAllByRole('link')).toEqual([])
    expect(within(table('How it’s used')).getByTitle('This computer no longer lists the run')).toHaveTextContent('j2-20261201-100000-1')
  })

  it('the run that made it is listed as that, and is not a use: the page says "not used yet" as the card does', async () => {
    const use = (wireTemplateDetail().uses as Record<string, unknown>[])[0]
    await mountLibrary(open(), {
      [AT(3)]: wireTemplateDetail({ uses: [{ ...use, action: 'created', made_here: true }], summary: { fields: 3, rules: 2, uses: 0, runs: 0, last_used: null } }),
    })
    await screen.findByRole('heading', { level: 2, name: NAME })
    expect(screen.getByText('3 fields · 2 rules · not used yet')).toBeInTheDocument()
    expect(rows('How it’s used')[0][2]).toBe('Made newv3 · the run that made it')
    expect(screen.getByText('Not used by any run yet: the row above is the run that made it.')).toBeInTheDocument()
  })

  it('a template no run used says so, and its summary says "not used yet"', async () => {
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail({ uses: [], uses_total: 0, summary: { fields: 3, rules: 2, uses: 0, runs: 0, last_used: null } }) })
    await screen.findByRole('heading', { level: 2, name: NAME })
    expect(screen.getByText('Not used by any run yet.')).toBeInTheDocument()
    expect(screen.getByText('3 fields · 2 rules · not used yet')).toBeInTheDocument()
  })

  it('a built-in names no maker, even when its record carries a seed run', async () => {
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail({ origin: 'starter', versions: [{ version: 3, origin: 'starter', made_by: { run: 'seed-run' } }] }) })
    await screen.findByRole('heading', { level: 2, name: NAME })
    expect(screen.queryByText(/seed-run/)).toBeNull()
    expect(screen.getByText('Ships with Sutra; no run made it.')).toBeInTheDocument()
  })
})

describe('versions', () => {
  it('lists what each version changed, in words', async () => {
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail() })
    await screen.findByRole('heading', { level: 2, name: NAME })
    const list = screen.getByRole('heading', { level: 3, name: 'Versions' }).parentElement as HTMLElement
    const items = within(list).getAllByRole('button')
    expect(items.map((b) => b.textContent)).toEqual([
      'v3latest+2 fields: sender_count, thread_countrun j2-20261213-090000-made, W-6 · 2026-12-13(shown)',
      'v2rules changedrun j2-20261212-090000-made · 2026-12-12',
      'v1First version2026-12-11',
    ])
    expect(items[0]).toHaveAttribute('aria-current', 'true')
    const none = { fieldsAdded: [], fieldsRemoved: [], rulesAdded: [], rulesRemoved: [], valuesChanged: [] }
    expect(changeWords({ ...none, fieldsRemoved: ['old'] })).toBe('−1 field: old')
    expect(changeWords({ ...none, valuesChanged: ['anchor', 'facts_used'] })).toBe('allowed values changed: anchor, facts_used')
    expect(changeWords(none)).toBe('Wording only (no field, allowed value or rule changed)')
  })

  it('the picker opens an older version in place (Back skips it, back to where the page was opened from), which says it is not the latest', async () => {
    const family = 'library/goal/work/test-pulse-r1'
    await mountLibrary(open(3), {
      [AT(3)]: wireTemplateDetail(),
      [AT(2, family)]: wireTemplateDetail({ version: 2, fields: [], summary: { fields: 1, rules: 1, uses: 1, runs: 1, last_used: '2026-12-01' } }),
    })
    await screen.findByRole('heading', { level: 2, name: NAME })
    fireEvent.change(screen.getByRole('combobox', { name: 'Version' }), { target: { value: '2' } })
    expect(await screen.findByText('older version · latest is v3')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Version' })).toHaveValue('2')
    expect(trail().at(-1)).toBe(`REPLACE /library?tab=templates&entry=${encodeURIComponent(`${NAME}@2`).replace(/%20/g, '+')}&family=${encodeURIComponent(family)}`)
  })

  it('a click on a version row opens that version', async () => {
    const family = 'library/goal/work/test-pulse-r1'
    const { net } = await mountLibrary(open(3), { [AT(3)]: wireTemplateDetail(), [AT(1, family)]: wireTemplateDetail({ version: 1 }) })
    await screen.findByRole('heading', { level: 2, name: NAME })
    fireEvent.click(screen.getByRole('button', { name: /^v1\s*First version/ }))
    await waitFor(() => expect(net.calls().at(-1)?.url).toBe(AT(1, family).replace('GET ', '')))
    expect(await screen.findByText('older version · latest is v3')).toBeInTheDocument()
  })
})

describe('the states of the page', () => {
  it('shows a loading skeleton until the template is read', async () => {
    let answer: (v: Record<string, unknown>) => void = () => {}
    await mountLibrary(open(), { [AT(3)]: () => new Promise((r) => (answer = r)) as Promise<Record<string, unknown>> })
    const skel = screen.getByRole('status', { name: 'Loading the template' })
    expect(skel).toHaveAttribute('aria-busy', 'true')
    await act(async () => answer(wireTemplateDetail()))
    expect(await screen.findByRole('heading', { level: 2, name: NAME })).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading the template' })).toBeNull()
  })

  it('a template the library does not list says so, with a link back to the Library that keeps its filter', async () => {
    await mountLibrary(`${open(9)}&origin=agent`, { [AT(9)]: () => errorEnvelope(404, 'not_found', 'no such template') })
    expect(await screen.findByText(`The library does not list “${NAME} v9”. A template made by a test run, or with no recorded maker, is never listed.`)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to the Library' })).toHaveAttribute('href', '/library?tab=templates&origin=agent')
  })

  it('a failed read says so and Retry asks again', async () => {
    let fail = true
    const { net } = await mountLibrary(open(), { [AT(3)]: () => (fail ? errorEnvelope(500, 'internal', 'boom') : wireTemplateDetail()) })
    expect(await screen.findByText('This template could not load right now.')).toBeInTheDocument()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { level: 2, name: NAME })).toBeInTheDocument()
    expect(net.calls()).toHaveLength(2)
  })

  it('"All templates" goes back to the list; the browser Back returns to the page the link came from', async () => {
    await mountLibrary(open(), { [AT(3)]: wireTemplateDetail(), 'GET /api/vault/library?kind=template&offset=0&limit=24': { items: [], total: 0, offset: 0, limit: 24, counts: {} } })
    await screen.findByRole('heading', { level: 2, name: NAME })
    fireEvent.click(screen.getByRole('link', { name: '← All templates' }))
    await waitFor(() => expect(where()).toBe('/library?tab=templates'))
    act(() => back())
    expect(await screen.findByRole('heading', { level: 2, name: NAME })).toBeInTheDocument()
  })
})

describe('the mapping', () => {
  it('drops a malformed use, keeps a sane version, and an unknown action or check reads "not recorded"', () => {
    const d = mapTemplateDetail({ name: 'x', version: 2, uses: [{ run: '' }, { run: 'j2-1', action: 'eaten', checks: 'maybe', outputs: [{ name: '' }, { name: 'a', exists: 'yes' }] }] })
    expect(d.uses).toHaveLength(1)
    expect([d.uses[0].action, d.uses[0].checks, d.uses[0].outputs]).toEqual(['not recorded', 'not recorded', [{ name: 'a', exists: false }]])
    expect([d.latest, d.usesTotal, d.builtOn, d.maker]).toEqual([2, 2, null, null])
  })
})
