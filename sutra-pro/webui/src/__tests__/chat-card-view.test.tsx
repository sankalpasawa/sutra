/** ChatCardView: every card type draws its words and links where the brief says (exact hrefs, built from lib/routes.ts and
 *  hitlink.ts, never a server page). Cards are read-only: no button writes anything. */
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { parseCard } from '../api/chatCards'
import { ChatCardView } from '../components/chat/ChatCardView'
import { cards } from '../test/fixtures/chatWire'

const draw = (raw: unknown): HTMLElement => {
  const card = parseCard(raw)
  if (!card) throw new Error('the fixture is not a card')
  const { container } = render(
    <MemoryRouter>
      <ChatCardView card={card} />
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

  it('approval: the question, options, impact and the projects it would start, link to Attention', () => {
    const c = draw(cards.approval)
    expect(screen.getByText('Add a Support team?')).toBeInTheDocument()
    expect(within(c).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Yes, add it', 'Not now', 'One new team', 'Support site'])
    expect(hrefs(c)).toEqual(['/attention'])
  })

  it('choice: the question and its options, link to Attention', () => {
    const c = draw(cards.choice)
    expect(screen.getByText('Which stack?')).toBeInTheDocument()
    expect(within(c).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Static site', 'Web app'])
    expect(hrefs(c)).toEqual(['/attention'])
  })

  it('node_approval: the question, link to Attention', () => {
    const c = draw(cards.node_approval)
    expect(screen.getByText('Allow the app tools for this step?')).toBeInTheDocument()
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

  it('answer_sources: "Sources: 3 checked, 1 could not be found", no link', () => {
    const c = draw(cards.answer_sources)
    expect(screen.getByText('Sources: 3 checked, 1 could not be found')).toBeInTheDocument()
    expect(hrefs(c)).toEqual([])
  })

  it('atom: the label, the goal and its rows as key/value, no link', () => {
    const c = draw(cards.atom)
    expect(screen.getByText('Check links')).toBeInTheDocument()
    expect(screen.getByText('Every link opens')).toBeInTheDocument()
    expect(screen.getByText('Result')).toBeInTheDocument()
    expect(screen.getByText('All 12 open')).toBeInTheDocument()
    expect(hrefs(c)).toEqual([])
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
