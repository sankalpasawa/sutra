/** The Result of a run that is no program: one file in the shape of what it is, several files, none, how each promise was checked, and the messages that wait
 *  for a yes. (A program's result: run-result-program.) */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ResultView } from '../screens/team/result/ResultView'
import { errorEnvelope, routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { file, flow, mountRun } from '../test/runKit'
import type { Given, Mounted } from '../test/runKit'

const D = 'dept=web-design'
const read = (name: string): string => `GET /api/artifact?name=${encodeURIComponent(name)}&${D}`
const plain = (body: string) => (): Response => new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain' } })
const gone = (): Response => new Response('', { status: 404 })
const item = (path: string, over: object = {}): object => ({ name: path, label: path, form: 'doc', file: path, type: path, ...over })
const list = (deliverables: object[], records: object[] = []): object => ({ deliverables, records })
const audit = (results: object[]): object => ({ audits: [{ cycle: 1, version: 1, all_pass: true, results }] })
const MET = { id: 'D1', item: 1, criterion: 'The page opens', verdict: 'met', pass: true, note: 'It opened in a browser' }
const OPEN = { id: 'D2', item: 2, criterion: 'Every row has a date', verdict: 'not met', pass: false, note: 'Two rows have none' }

let h: Harness | null = null
afterEach(() => {
  cleanup()
  expect(h?.unmatched() ?? []).toEqual([])
  h?.restore()
  h = null
})
function boot(listing: object | (() => Response), routes: RouteTable = {}, given: Given = {}): Mounted {
  h = routeFetch({ [`GET /api/artifacts?${D}`]: listing, [`GET /api/artifacts/groups?${D}`]: { schema: 'artifacts-groups/1', main: null, groups: [] }, [read('receipts.jsonl')]: gone, ...routes })
  return mountRun(<ResultView />, { state: { status: 'waiting', outcome: 'Done' }, view: { tab: 'result' }, ...given })
}
const about = (): Promise<HTMLElement> => screen.findByRole('complementary', { name: 'About the result' })

describe('one file', () => {
  it('a page stands in its sandboxed frame and opens in the browser', async () => {
    boot(list([item('site/index.html', { form: 'page', label: 'Website' })]), { [read('site/index.html')]: plain('<h1>Hi</h1>') }, { state: { status: 'waiting', outcome: 'Done', page: '' } })
    const frame = await screen.findByTitle('site/index.html')
    expect(frame).toHaveAttribute('sandbox', '')
    expect(frame).toHaveAttribute('src', `/view?name=site%2Findex.html&${D}`)
    expect(within(await about()).getByRole('link', { name: 'Open the page' })).toHaveAttribute('href', `/view?name=site%2Findex.html&${D}`)
  })

  it('a page in a folder is the result, the highest one, with its files under it; what the engine keeps is no result', async () => {
    const page = boot(list([item('shop/help/index.html'), item('shop/index.html', { name: 'The shop' }), item('shop/data.js', { name: 'The prices' }), item('agent/receipts.json'), item('realization.md'), item('site/shots/a.png')]), { [read('shop/index.html')]: plain('<script src="data.js"></script>') })
    expect(await screen.findByTitle('The shop')).toHaveAttribute('src', `/view?name=shop%2Findex.html&${D}`)
    expect(await screen.findByText('Shown without its scripts. Open it to see it work.')).toBeInTheDocument()
    const side = within(await about())
    expect(side.getByRole('link', { name: 'Open the page' })).toHaveAttribute('href', `/view?name=shop%2Findex.html&${D}`)
    expect(side.getByRole('link', { name: 'Download' })).toHaveAttribute('download', 'index.html')
    const others = within(screen.getByRole('region', { name: 'The other files' }))
    expect(others.getAllByRole('button').map((b) => b.textContent)).toEqual(['index.htmlin shop/help', 'data.jsin shop, The prices'])
    fireEvent.click(others.getByRole('button', { name: /data\.js/ }))
    expect(page.went).toEqual([{ tab: 'files', file: 'shop/data.js' }])
  })

  it('a paper is read here, printed, or saved; the table that belongs to it opens under Files', async () => {
    const page = boot(list([item('report.md')], [item('report.csv')]), { [read('report.md')]: plain('# July\n\nAll paid.\n') }, { state: { status: 'waiting', outcome: 'Done', files: ['report.docx'] } })
    expect(within(await screen.findByRole('article', { name: 'report.md' })).getByRole('heading', { name: 'July' })).toBeInTheDocument()
    const side = within(await about())
    expect(side.getByRole('button', { name: 'Print' })).toBeEnabled()
    expect(side.getByRole('link', { name: 'Save as a Word file' })).toHaveAttribute('href', expect.stringContaining('report.docx'))
    fireEvent.click(side.getByRole('button', { name: 'Open as a table' }))
    expect(page.went).toEqual([{ tab: 'files', file: 'report.csv' }])
  })

  it.each(['report.md', 'site/index.html'])('%s that you changed in the project folder since says so, and leads to the changes', async (path) => {
    const page = boot(list([item(path)]), { [read(path)]: plain('Hello') }, { state: { status: 'waiting', outcome: 'Done', folder_changed: { folder: '/p', files: [path] } } })
    expect(await screen.findByText(/^You changed this file since\./)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'See the changes' }))
    expect(page.went).toEqual([{ tab: 'files', file: path, at: 'changes' }])
  })

  it('a table, a kind that has no view here, and one that cannot be read', async () => {
    boot(list([item('rows.csv')]), { [read('rows.csv')]: plain('name\nAnn\n') })
    expect(await screen.findByRole('cell', { name: 'Ann' })).toBeInTheDocument()
    cleanup()
    h!.restore()
    boot(list([item('all.zip')]))
    expect(await screen.findByText('This kind of file does not open here. Download it, or open its folder.')).toBeInTheDocument()
    expect(within(await about()).getByRole('link', { name: 'Download' })).toHaveAttribute('download', 'all.zip')
    cleanup()
    h!.restore()
    let no = true
    boot(list([item('notes.md')]), { [read('notes.md')]: () => (no ? errorEnvelope(413, 'too_large', 'too large') : plain('It works.')()) })
    expect(await screen.findByText('The result could not be read')).toBeInTheDocument()
    no = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('It works.', { selector: 'article *' })).toBeInTheDocument()
  })
})

describe('no main file', () => {
  it('several files stand side by side, and each opens under Files', async () => {
    const page = boot(list([item('a.py'), item('b.py')]))
    fireEvent.click(await screen.findByRole('button', { name: /b\.py/ }))
    expect(page.went).toEqual([{ tab: 'files', file: 'b.py' }])
  })
  it('none says where to look instead; a list that cannot be read says so', async () => {
    boot(list([]))
    expect(await screen.findByText('What it found out stands in the chat.')).toBeInTheDocument()
    cleanup()
    h!.restore()
    boot(() => errorEnvelope(500, 'internal', 'boom'))
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})

describe('what you asked for', () => {
  const given: Given = { state: { status: 'waiting', outcome: 'Done with open items', ...audit([MET, OPEN]) }, flows: [flow('W-1', { checks: { passed: 4, run: 4 } })] }

  it('says what is met and what is still open; saying what to do puts words in the chat and starts nothing', async () => {
    const page = boot(list([]), {}, given)
    const side = within(await about())
    expect(side.getByText('Two rows have none.')).toBeInTheDocument()
    fireEvent.click(side.getByRole('button', { name: 'Say what to do' }))
    expect(page.went).toEqual([{ side: 'chat', of: '' }])
    expect(h!.calls().filter((c) => c.method !== 'GET')).toEqual([])
  })

  it('a remark and what could not be checked stand in words beside their signs', async () => {
    const UNSURE = { criterion: 'It sends', verdict: 'BLOCKED_BY_EVIDENCE', pass: false, note: 'No key was given' }, REMARK = { criterion: 'It is quick', verdict: 'PASS_WITH_WARNING', pass: true, note: 'Slow at first' }
    boot(list([]), {}, { state: { status: 'waiting', outcome: 'Done', ...audit([MET, REMARK, UNSURE]) } })
    const side = within(await about())
    expect(side.getAllByRole('listitem').map((x) => x.textContent)).toEqual(['metThe page opens', 'It is quickMet, with a remark.', 'It sendsCould not be checked.'])
    expect(side.getByText('It could not be checked. No key was given.')).toBeInTheDocument()
    expect(side.queryByText(/nobody judged/i)).toBeNull()
  })

  it('a saved run is only looked at', async () => {
    h = routeFetch({ [`GET /api/artifacts?${D}&run=j2-1`]: list([]), [`GET /api/artifacts/groups?${D}&run=j2-1`]: { schema: 'artifacts-groups/1', main: null, groups: [] }, [`${read('receipts.jsonl')}&run=j2-1`]: gone })
    mountRun(<ResultView />, { ...given, run: 'j2-1' })
    expect(within(await about()).queryByRole('button', { name: 'Say what to do' })).toBeNull()
  })

  it('How it was checked: each promise with its proof, what was mended on the way, what the team decided, and the way back', async () => {
    const RECEIPTS = [false, true].map((pass, i) => JSON.stringify({ atom: 'W-1.a1', type: 'test-passed', check: 'the total is right', target: 'tests/test_sum.py', pass, attempt: i + 1, by: 'code', actual: '', evidence: '' })).join('\n')
    const page = boot(list([]), { [read('receipts.jsonl')]: plain(RECEIPTS), [`GET /api/decisions?${D}`]: { decisions: [] }, [read('summary.json')]: gone, [`GET /api/agent-counters?${D}`]: {} }, given)
    fireEvent.click(within(await about()).getByRole('button', { name: 'How it was checked' }))
    const table = await screen.findByRole('table', { name: 'What you asked for, and how it was proved' })
    expect(within(table).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual([expect.stringContaining('It opened in a browser.'), expect.stringContaining('Two rows have none.')])
    expect(screen.getByText('Checked twice: by its builder, then by the Reviewer.')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'the total is right.' }))
    expect(page.went).toEqual([{ side: 'workflow', of: 'W-1' }])
    // the focus goes to what has just come, and back again
    const back = screen.getByRole('button', { name: 'Back to the result' })
    expect(back).toHaveFocus()
    fireEvent.click(back)
    expect(within(await about()).getByRole('button', { name: 'How it was checked' })).toHaveFocus()
  })

  it.each([
    [1, 'See it'],
    [2, 'See each one'],
  ])('How it was checked, with %s decided for you, leads to them by "%s"', async (n, words) => {
    const decisions = Array.from({ length: n }, (_, i) => ({ id: `D-${i + 1}`, text: `Choice ${i + 1}` }))
    const page = boot(list([]), { [read('receipts.jsonl')]: gone, [`GET /api/decisions?${D}`]: { decisions }, [read('summary.json')]: gone, [`GET /api/agent-counters?${D}`]: {} }, given)
    fireEvent.click(within(await about()).getByRole('button', { name: 'How it was checked' }))
    fireEvent.click(await screen.findByRole('button', { name: words }))
    expect(page.went).toEqual([{ side: 'decisions' }])
  })

  it.each([
    [1, '1 round, the last one passed all'],
    [0, null],
    [null, null],
  ])('How it was checked counts the reviews of this run, not those of the run it goes on from: %s', async (rounds, words) => {
    const SUMMARY = JSON.stringify({ run: 'r', outcome: 'Done', audits: [false, false, true].map((all_pass, i) => ({ cycle: i + 1, version: i + 1, all_pass, verdicts: [] })) })
    boot(list([]), { [read('receipts.jsonl')]: gone, [`GET /api/decisions?${D}`]: { decisions: [] }, [read('summary.json')]: plain(SUMMARY), [`GET /api/agent-counters?${D}`]: { audit: { rounds, sent_back: 0 } } }, given)
    fireEvent.click(within(await about()).getByRole('button', { name: 'How it was checked' }))
    if (words) return void expect(await screen.findByText(words)).toBeInTheDocument()
    await waitFor(() => expect(h!.calls().some((c) => c.url.includes('agent-counters'))).toBe(true))
    expect(screen.queryByText('Reviews')).toBeNull()
  })
})

describe('messages that wait for a yes', () => {
  const SENDS = [{ type: 'real_data_dry_run', id: 'rr-1', workflow: 'W-2', preview: [{ via: 'Slack', to: 'Ann', count: 2 }, { via: 'Email', to: 'Bob', count: 1 }] }]
  const given: Given = { state: { status: 'waiting', paused: { kind: 'send_confirm', msg: 'Send them?', label: '' } }, flows: [flow('W-1', { files: [file('letter.md')] }), flow('W-2', { name: 'Send', reads: ['W-1'] })] }

  it('who gets how many, and the words; nothing here can send', async () => {
    boot(list([]), { [read('receipts.jsonl')]: plain(SENDS.map((x) => JSON.stringify(x)).join('\n')), [read('letter.md')]: plain('Dear {name}') }, given)
    const rows = within(await screen.findByRole('table', { name: 'Who gets a message' })).getAllByRole('row').slice(1)
    expect(rows.map((r) => r.textContent)).toEqual(['AnnSlack2', 'BobEmail1'])
    expect(await screen.findByText('Dear {name}')).toBeInTheDocument()
    expect(screen.getByText(/Nothing goes out before you say yes\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /send/i })).toHaveTextContent('W2 Send') // only the way to the workflow
    expect(h!.calls().every((c) => c.method === 'GET')).toBe(true)
  })

  it('a page that goes out as a message stands in a frame that runs no script; the other texts and the practice run are one press away', async () => {
    const printed = { schema: 'run-output/1', receipt: 'rr-1', status: 'ok', results: [], stdout: { tail: 'Would send 3 messages', lines_total: 1, truncated: false } }
    boot(
      list([]),
      { [read('receipts.jsonl')]: plain(SENDS.map((x) => JSON.stringify(x)).join('\n')), [read('short.md')]: plain('Dear Ann'), [`GET /api/run-output?${D}&id=rr-1`]: printed },
      { ...given, flows: [flow('W-1', { files: [file('letter.html'), file('short.md')] }), flow('W-2', { name: 'Send', reads: ['W-1'] })] },
    )
    const frame = await screen.findByTitle('letter.html')
    expect(frame).toHaveAttribute('sandbox', '')
    expect(frame).toHaveAttribute('src', `/view?name=letter.html&${D}`)
    fireEvent.change(screen.getByRole('combobox', { name: 'Which text' }), { target: { value: 'short.md' } })
    expect(await screen.findByText('Dear Ann')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'The practice run' }))
    expect(await screen.findByText(/Would send 3 messages/)).toBeInTheDocument()
    expect(screen.queryByText('Dear Ann')).toBeNull()
  })

  it('after a no it says that nothing was sent; after the run for real, when it went out', async () => {
    const answer = (yes: boolean, more: object[] = []): string => [...SENDS, { type: 'send_approval', workflow: 'W-2', answer: yes ? 'yes' : 'no' }, ...more].map((x) => JSON.stringify(x)).join('\n')
    boot(list([]), { [read('receipts.jsonl')]: plain(answer(false)), [read('letter.md')]: plain('Dear') }, given)
    expect(await screen.findByText('You said no. Nothing is sent.')).toBeInTheDocument()
    cleanup()
    h!.restore()
    boot(list([]), { [read('receipts.jsonl')]: plain(answer(true, [{ type: 'real_run', workflow: 'W-2', id: 'rr-2', t: '2026-12-01T09:30:00', exit: 0 }])), [read('letter.md')]: plain('Dear') }, { ...given, state: { status: 'waiting', outcome: 'Done' } })
    expect(await screen.findByText(/^Sent .* at 09:30\.$/)).toBeInTheDocument()
  })

  it.each([
    ['Option 2', 'You said no. Nothing is sent.', 'You said no. Nothing is sent.'],
    ['Better not today', 'You said no. Nothing is sent.', 'You said no. Nothing is sent.'],
    ['Option 1', 'You said yes. 3 messages go out.', 'You said yes. The program fills in this text for each one.'],
    ['yes, please', 'You said yes. 3 messages go out.', 'You said yes. The program fills in this text for each one.'],
  ])('the answer that was just given (%s) is told before the record has it', async (answered, h1, foot) => {
    const page = boot(list([]), { [read('receipts.jsonl')]: plain(SENDS.map((x) => JSON.stringify(x)).join('\n')), [read('letter.md')]: plain('Dear') }, given)
    expect(await screen.findByText(/Nothing goes out before you say yes\./)).toBeInTheDocument()
    page.now({ answered })
    expect(page.setHeadline).toHaveBeenLastCalledWith(expect.objectContaining({ h1 }))
    expect(screen.getByText(foot)).toBeInTheDocument()
    page.now({ answered: '' }) // the run asks again
    expect(page.setHeadline).toHaveBeenLastCalledWith(expect.objectContaining({ h1: '3 messages are ready to go out.' }))
  })

  it('the headline says how many went out, and nothing of the kind when the sending broke off', async () => {
    const sent = (exit: number): string => [...SENDS, { type: 'send_approval', workflow: 'W-2', answer: 'yes' }, { type: 'real_run', workflow: 'W-2', id: 'rr-2', t: '2026-12-01T09:30:00', exit }].map((x) => JSON.stringify(x)).join('\n')
    for (const exit of [0, 1]) {
      const page = boot(list([]), { [read('receipts.jsonl')]: plain(sent(exit)), [read('letter.md')]: plain('Dear') }, { ...given, state: { status: 'waiting', outcome: 'Done' } })
      await screen.findByText(exit ? /^It ran, but ended with an error/ : /^Sent .* at /)
      const heads = page.setHeadline.mock.calls.map(([x]) => (x as { h1: string } | null)?.h1).filter(Boolean)
      expect(heads).toEqual(exit ? [] : expect.arrayContaining(['3 messages went out.']))
      cleanup()
      h!.restore()
    }
    h = null
  })

  it('of a run that stopped, the headline stays, and a list of packages is no message', async () => {
    const lines = [...SENDS, { type: 'send_approval', workflow: 'W-2', answer: 'yes' }, { type: 'real_run', workflow: 'W-2', id: 'rr-2', t: '2026-12-01T09:30:00', exit: 0 }]
    const flows = [flow('W-1', { files: [file('requirements.txt'), file('README.md')] }), flow('W-2', { name: 'Send', reads: ['W-1'] })]
    const page = boot(list([]), { [read('receipts.jsonl')]: plain(lines.map((x) => JSON.stringify(x)).join('\n')), 'GET /api/run-output?dept=web-design&id=rr-2': () => errorEnvelope(404, 'not_found', 'no record') }, { state: { status: 'waiting', outcome: 'Stopped: budget reached' }, flows })
    expect(await screen.findByText('What it printed could not be read')).toBeInTheDocument()
    await screen.findByText(/^Sent .* at /)
    expect(page.setHeadline.mock.calls.filter(([x]) => x !== null)).toEqual([])
    expect(screen.queryByText('Written in')).toBeNull()
    expect(screen.queryByRole('radio', { name: 'The message' }) ?? screen.queryByRole('button', { name: 'The message' })).toBeNull()
  })
})
