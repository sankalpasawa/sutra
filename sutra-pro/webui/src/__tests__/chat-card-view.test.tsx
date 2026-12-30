/** ChatCardView: every card type draws its words and links where the brief says (exact hrefs, built from lib/routes.ts and
 *  hitlink.ts, never a server page). Cards are read-only: no button writes anything. */
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { parseCard } from '../api/chatCards'
import { ChatCardView } from '../components/chat/ChatCardView'
import { cards } from '../test/fixtures/chatWire'

const draw = (raw: unknown, answered = false, at = '/'): HTMLElement => {
  const card = parseCard(raw)
  if (!card) throw new Error('the fixture is not a card')
  const { container } = render(
    <MemoryRouter initialEntries={[at]}>
      <ChatCardView card={card} answered={answered} />
    </MemoryRouter>,
  )
  return container
}
const hrefs = (el: HTMLElement): string[] => Array.from(el.querySelectorAll('a')).map((a) => a.getAttribute('href') ?? '')

describe('ChatCardView: title and link of each card type', () => {
  it('task: "Your Web Design team is on it", links to the team', () => {
    const c = draw(cards.task)
    expect(screen.getByText('Your Web Design team is on it')).toBeInTheDocument()
    expect(screen.getByText('Build the landing page')).toBeInTheDocument()
    expect(screen.getByText('Working on it')).toBeInTheDocument()
    expect(hrefs(c)).toEqual(['/team/web-design'])
  })

  it.each([
    ['queued', 'Your Web Design team has this to do', 'Waiting to start'],
    ['blocked', 'Your Web Design team has this to do', 'Waiting for another team'],
    ['cancelled', 'Your Web Design team was stopped', 'Cancelled'],
  ])('a task that is %s is not said to be at work', (status, words, line) => {
    draw({ ...cards.task, status })
    expect(screen.getByText(words)).toBeInTheDocument()
    expect(screen.getByText(line)).toBeInTheDocument()
  })

  it('task and done with a project link to the project, else to the team (dept_id only)', () => {
    let c = draw({ ...cards.task, project_id: 'p_1' })
    expect(hrefs(c)).toEqual(['/project/p_1'])
    expect(screen.getByRole('link', { name: 'Open the project' })).toBeInTheDocument()
    cleanup()
    c = draw({ type: 'done', dept_id: 'web-design', dept_name: 'Web Design', status: 'done' })
    expect(hrefs(c)).toEqual(['/team/web-design'])
    cleanup()
    c = draw({ ...cards.done, project_id: 'p_1' })
    expect(hrefs(c)).toEqual(['/project/p_1'])
  })

  it('done: the headline follows the status, the outcome is shown, the team comes from report.dept_id', () => {
    const c = draw(cards.done)
    expect(screen.getByText('Your Web Design team is done')).toBeInTheDocument()
    expect(screen.getByText('The page is live.')).toBeInTheDocument()
    expect(hrefs(c)).toEqual(['/team/web-design'])
  })

  it.each([
    ['done_with_open_items', 'Your Web Design team is done, with some things left open'],
    ['crashed', 'Your Web Design team ran into a problem'],
    ['stopped', 'Your Web Design team was stopped'],
  ])('done with status %s says "%s"', (status, words) => {
    draw({ ...cards.done, status })
    expect(screen.getByText(words)).toBeInTheDocument()
  })

  it('a long outcome is clamped behind "Show more"', () => {
    draw({ ...cards.done, outcome: 'word '.repeat(120) })
    expect(screen.getByRole('button', { name: 'Show more' })).toBeInTheDocument()
  })

  it('team_chat started: "Started Web Design" and the link "Open its chat" to /chat/cs_dept_web', () => {
    const c = draw(cards.team_chat)
    expect(screen.getByText('Started Web Design')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open its chat' })).toHaveAttribute('href', '/chat/cs_dept_web')
    expect(hrefs(c)).toEqual(['/chat/cs_dept_web'])
  })

  it('team_chat question: "{name} has a question for you"', () => {
    draw({ ...cards.team_chat, about: 'question' })
    expect(screen.getByText('Web Design has a question for you')).toBeInTheDocument()
  })

  it('needs_you: the question, its options as a read-only list, and "Answer in Attention"', () => {
    const c = draw(cards.needs_you)
    expect(screen.getByText('Web Design has a question for you')).toBeInTheDocument()
    expect(screen.getByText('Which brand colour should the page use?')).toBeInTheDocument()
    expect(within(c).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Rust', 'Slate', 'Moss'])
    expect(hrefs(c)).toEqual(['/attention'])
    expect(within(c).queryAllByRole('button')).toHaveLength(0)
  })

  it('approval: the question, impact and the projects it would start, link to Attention; its answers are no list that looks like buttons', () => {
    const c = draw(cards.approval)
    expect(screen.getByText('Add a Support team?')).toBeInTheDocument()
    expect(within(c).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['One new team', 'Support site'])
    expect(hrefs(c)).toEqual(['/attention'])
  })

  it('choice: the question and its options; Attention does not have it, so nothing links there', () => {
    const c = draw(cards.choice)
    expect(screen.getByText('Which stack?')).toBeInTheDocument()
    expect(within(c).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Static site', 'Web app'])
    expect(hrefs(c)).toEqual([])
  })

  it('node_approval: the question, link to Attention, and no word of the program', () => {
    const c = draw(cards.node_approval)
    expect(screen.getByText('Allow the app tools for this step?')).toBeInTheDocument()
    expect(c).not.toHaveTextContent('allow_once')
    expect(hrefs(c)).toEqual(['/attention'])
  })

  it('system_permission: the permission and its steps, link to Attention', () => {
    const c = draw(cards.system_permission)
    expect(screen.getByText('Screen recording')).toBeInTheDocument()
    expect(within(c).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Open System Settings', 'Allow Sutra Pro'])
    expect(hrefs(c)).toEqual(['/attention'])
  })

  it('chart_change: the summary, the counts, "Waiting for your yes or no." while pending, link to the org chart', () => {
    const c = draw(cards.chart_change)
    expect(screen.getByText('Add a Support team under Operations')).toBeInTheDocument()
    expect(screen.getByText('1 added')).toBeInTheDocument()
    expect(screen.getByText('Waiting for your yes or no.')).toBeInTheDocument()
    expect(hrefs(c)).toEqual(['/agent-org'])
  })

  it('deliverable: the label, the report as markdown, the changed files, link to the team', () => {
    const c = draw(cards.deliverable)
    expect(screen.getByText('Project work report')).toBeInTheDocument()
    expect(screen.getByText('Report')).toBeInTheDocument()
    expect(c.querySelector('strong')?.textContent).toBe('done')
    expect(screen.getByText('index.html')).toBeInTheDocument()
    expect(hrefs(c)).toEqual(['/team/web-design'])
    cleanup()
    expect(hrefs(draw(cards.deliverable, false, '/team/web-design?tab=map'))).toEqual([]) // it stands on that page
  })

  it('deliverable with git saying nothing changed says so; with no `changes` it says nothing of files', () => {
    draw({ ...cards.deliverable, changes: { files: [], more: 0 } })
    expect(screen.getByText('No files changed.')).toBeInTheDocument()
    cleanup()
    const noChanges = Object.fromEntries(Object.entries(cards.deliverable).filter(([k]) => k !== 'changes'))
    draw(noChanges)
    expect(screen.queryByText('No files changed.')).toBeNull()
    expect(screen.queryByText('Files changed')).toBeNull()
  })

  const found = { path: 'menu.md', start: 3, end: 4, label: 'checked', how: 'quote', quote: 'Soup of the day' }
  const lost = { path: 'prices/2026.csv', start: 900, end: 910, label: 'could not find', reason: 'The file has 40 lines.' }
  it('answer_sources: each source with its lines and what the check found, and what was not checked', () => {
    const c = draw({ ...cards.answer_sources, sources: [found, lost], more: 4, tried: 1 })
    expect(screen.getByText('1 of 2 sources was checked, 1 could not be found.')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'menu.md lines 3 to 4, checkedSoup of the day',
      'prices/2026.csv lines 900 to 910, could not find: the file has 40 lines',
      'and 4 more that were not checked',
    ])
    expect(screen.getByText(/tried once to change something or to reach the web/)).toBeInTheDocument()
    expect(screen.getByText(/does not mean that the answer is right/)).toBeInTheDocument()
    expect(hrefs(c)).toEqual([])
  })

  it.each([
    [[], 'No sources given. Nothing in this answer points to a file, so none of it was checked.'],
    [[lost], 'The source could not be found. Do not rely on this answer until you have looked yourself.'],
    [[lost, lost], 'None of the 2 sources could be found. Do not rely on this answer until you have looked yourself.'],
    [[found], 'The source was checked.'],
    [[found, found], 'All 2 sources were checked.'],
  ])('answer_sources in one sentence: %#', (sources, says) => {
    draw({ ...cards.answer_sources, sources })
    expect(screen.getByText(says)).toBeInTheDocument()
  })

  it.each([
    ['opened', 'Every link opens, at work'],
    ['closed', 'Every link opens'],
    ['verify_failed', 'Every link opens, did not pass'],
    ['abandoned', 'Every link opens, given up'],
  ])('a step of an agent that is %s is one line, without the words of the record', (outcome, line) => {
    const c = draw({ ...cards.atom, outcome })
    expect(c.querySelector('.cc-step')).toHaveTextContent(line)
    expect(c.querySelector('.cc-step .k-gr')?.textContent).toBe(line)
    expect(screen.queryAllByRole('img', { name: 'done' })).toHaveLength(outcome === 'closed' ? 1 : 0)
    expect(hrefs(c)).toEqual([])
  })

  it.each([
    ['crashed', "Crashed: KeyError: 'atom'", 'Something went wrong, and it stopped. What was built is kept.'],
    ['stopped', 'Stopped: stopped on request', 'It was stopped before it finished.'],
    ['stopped', 'Stopped: stopped by you', 'You stopped it.'],
    ['done', 'Its test passed when code reran it and every done-when item, rubric item and necessary condition passed', ''],
    ['done_with_open_items', "W-24's real run has not run; W-25's real run has not run", ''],
  ])('how a team ended (%s, "%s") is said in plain words', (status, outcome, words) => {
    const c = draw({ ...cards.done, status, outcome, title: '' })
    expect([...c.querySelectorAll('.cc-text')].map((n) => n.textContent)).toEqual(words ? [words] : [])
  })

  it('a request that the server cut ends with "…", a whole one does not', () => {
    draw({ ...cards.done, title: 'Build a small tool that reads the orders of the month and for' })
    expect(screen.getByText('Build a small tool that reads the orders of the month and for…')).toBeInTheDocument()
    cleanup()
    draw({ ...cards.task, title: 'Build a small tool that reads the orders of the month.' })
    expect(screen.getByText('Build a small tool that reads the orders of the month.')).toBeInTheDocument()
  })

  it('a question that is over says so, and leads to no answer any more', () => {
    for (const card of [cards.needs_you, cards.approval, cards.choice, cards.node_approval, cards.system_permission]) {
      const c = draw(card, true)
      expect(screen.getByText('Answered.')).toBeInTheDocument()
      expect(hrefs(c)).toEqual([])
      cleanup()
    }
    const c = draw({ ...cards.team_chat, about: 'question' }, true)
    expect(screen.getByText('Web Design had a question for you')).toBeInTheDocument()
    expect(screen.getByText('Answered.')).toBeInTheDocument()
    expect(hrefs(c)).toEqual(['/chat/cs_dept_web'])
    cleanup()
    draw(cards.team_chat, true)
    expect(screen.queryByText('Answered.')).toBeNull()
  })

  it('an unknown type is a muted "Card (mystery)" line, never blank', () => {
    const c = draw({ type: 'mystery', body: {} })
    expect(c.textContent).toBe('Card (mystery)')
  })

  it('a card of a known type with every field hostile still draws a sentence, never "[object Object]"', () => {
    const c = draw({ type: 'approval', question: {}, options: 'x', impact: {} })
    expect(c.textContent).toBe('A decision is waiting for youAnswer in Attention')
    expect(c.textContent).not.toContain('[object Object]')
  })
})
