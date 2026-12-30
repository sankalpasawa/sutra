/** ChatCardView — a stored `card` message drawn as a read-only summary. Nothing here writes: a question of the company's chat that is
 *  open is drawn by OpenAsk, with its answers; any other card that asks something links to Attention. Links are React Router `<Link to>` built from lib/routes.ts
 *  (and hitlink.ts for a chat); a card whose link has no target draws none. A card of an unknown type is a muted
 *  "Card (<type>)" line, never blank. The words come from api/chatCards.ts `parseCard`, which has already made every
 *  field a plain string. What the engine or a broken program wrote about itself is not among them: it is in the project's Raw chat. */
import type { ReactElement, ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import type { ChatCard } from '../../api/chatCards'
import { stopWords, textOf } from '../../lib/projectText'
import { agentOrgRoute, projectRoute, teamRoute } from '../../lib/routes'
import { SANDBOX_REFUSAL_MARK, closedRoom, isSandboxRefusal } from '../../lib/sandboxRefusal'
import { SandboxCard } from '../sandbox/SandboxCard'
import { ClampText } from '../ui/ClampText'
import { Mark } from '../ui/Mark'
import type { State } from '../ui/Mark'
import { Markdown } from './markdown'
import { chatHitHref } from './hitlink'
import '../../styles/chat-cards.css'

const ATTENTION_ROUTE = '/attention'

const STATUS_WORD: Record<string, string> = {
  blocked: 'Waiting for another team',
  queued: 'Waiting to start',
  starting: 'Starting',
  running: 'Working on it',
  waiting_user: 'Waiting for you',
  done: 'Done',
  done_with_open_items: 'Done, with some things left open',
  stopped: 'Stopped',
  crashed: 'Ran into a problem',
  cancelled: 'Cancelled',
}
const DECISION_WORD: Record<string, string> = { reuse: 'Use what is there', add: 'Add to the chart', rearrange: 'Rearrange the chart' }
const FILE_WORD: Record<string, string> = { new: 'new', modified: 'changed', deleted: 'deleted', reverted: 'put back' }

const team = (name: string): string => (name.trim() === '' ? 'Your team' : `Your ${name.trim()} team`)

/** "Your Web team is done" and its siblings, by the task's final status. */
function doneHeadline(name: string, status: string): string {
  const who = team(name)
  switch (status) {
    case 'done_with_open_items':
      return `${who} is done, with some things left open`
    case 'crashed':
      return `${who} ran into a problem`
    case 'stopped':
    case 'cancelled':
      return `${who} was stopped`
    default:
      return `${who} is done`
  }
}

/** "Your Web team is on it", only while it is. */
function taskHeadline(name: string, status: string): string {
  if (status === 'blocked' || status === 'queued') return `${team(name)} has this to do`
  return ['starting', 'running', 'waiting_user', ''].includes(status) ? `${team(name)} is on it` : doneHeadline(name, status)
}

/** How it ended, in the words of the project's own page. */
function endWords(status: string, outcome: string): string {
  if (isSandboxRefusal(outcome)) return closedRoom(`T${outcome.slice(outcome.indexOf(SANDBOX_REFUSAL_MARK) + 1)}`)
  if (status === 'crashed') return 'Something went wrong, and it stopped. What was built is kept.'
  if (status !== 'stopped' && status !== 'cancelled') return /\bW-\d/.test(outcome) ? '' : textOf(outcome)
  const why = stopWords(outcome, null)
  return why && `${why}.`
}

/** A request as a title: the server cuts it after 60 letters and does not say so (textutil.py `one_line_title`). */
const titled = (t: string): string => (t.length > 50 && !/[.!?…]$/.test(t) ? `${t}…` : t)

/** One step of an agent: its sign and, unless it is done, what became of it. */
const STEP: Record<string, [State, string]> = {
  opened: ['live', 'at work'],
  closed: ['done', ''],
  verify_failed: ['bad', 'did not pass'],
  refused: ['bad', 'refused'],
  abandoned: ['stop', 'given up'],
}

type Source = Extract<ChatCard, { type: 'answer_sources' }>['sources'][number]

/** What the check of the sources came to, in one of four sentences (D353). */
function sourcesSay(sources: readonly Source[]): string {
  const n = sources.length
  const found = sources.filter((s) => s.checked).length
  if (n === 0) return 'No sources given. Nothing in this answer points to a file, so none of it was checked.'
  if (found === 0) return `${n === 1 ? 'The source could not be found' : `None of the ${n} sources could be found`}. Do not rely on this answer until you have looked yourself.`
  if (found === n) return n === 1 ? 'The source was checked.' : `All ${n} sources were checked.`
  return `${found} of ${n} sources ${found === 1 ? 'was' : 'were'} checked, ${n - found} could not be found.`
}
/** "lines 3 to 4, checked", "could not find: the file has 40 lines". */
function sourceSays({ start, end, checked, why }: Source): string {
  const lines = start === 0 ? '' : end > start ? `lines ${start} to ${end}, ` : `line ${start}, `
  return `${lines}${checked ? 'checked' : `could not find${why && `: ${why.charAt(0).toLowerCase()}${why.slice(1).replace(/\.$/, '')}`}`}`
}

/** Where a task or done card opens: its project's page, else its team's. */
function workLink(projectId: string, deptId: string): { to: string; label: string } | null {
  if (projectId.trim() !== '') return { to: projectRoute(projectId), label: 'Open the project' }
  if (deptId.trim() !== '') return { to: teamRoute(deptId), label: 'Open the team' }
  return null
}

export function List({ items, ordered = false, label }: { items: string[]; ordered?: boolean; label?: string }): ReactElement | null {
  if (items.length === 0) return null
  const Tag = ordered ? 'ol' : 'ul'
  return (
    <>
      {label && <div className="cc-label">{label}</div>}
      <Tag className="cc-list">
        {items.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </Tag>
    </>
  )
}

const ANSWER = { to: ATTENTION_ROUTE, label: 'Answer in Attention' }

function Card({ type, title, link, answered = false, children }: { type: string; title: string; link?: { to: string; label: string } | null; answered?: boolean; children?: ReactNode }): ReactElement {
  const here = useLocation().pathname
  return (
    <div className="cc" data-card={type}>
      <div className="cc-title">{title}</div>
      {children}
      {answered && <div className="cc-meta">Answered.</div>}
      {link && link.to !== here && !(answered && link === ANSWER) && (
        <Link className="cc-link" to={link.to}>
          {link.label}
        </Link>
      )}
    </div>
  )
}

export function ChatCardView({ card, answered = false }: { card: ChatCard; answered?: boolean }): ReactElement {
  switch (card.type) {
    case 'task':
      return (
        <Card type="task" title={taskHeadline(card.deptName, card.status)} link={workLink(card.projectId, card.deptId)}>
          {card.title && <div className="cc-text">{titled(card.title)}</div>}
          {STATUS_WORD[card.status] && <div className="cc-meta">{STATUS_WORD[card.status]}</div>}
        </Card>
      )
    case 'done': {
      const end = endWords(card.status, card.outcome)
      return (
        <Card type="done" title={doneHeadline(card.deptName, card.status)} link={workLink(card.projectId, card.deptId)}>
          {card.title && <div className="cc-text">{titled(card.title)}</div>}
          {end && (
            <div className="cc-text">
              <ClampText text={end}>{end}</ClampText>
            </div>
          )}
          {isSandboxRefusal(card.outcome) && <SandboxCard />}
        </Card>
      )
    }
    case 'team_chat': {
      const name = card.name.trim() === '' ? 'A team' : card.name.trim()
      return (
        <Card
          type="team_chat"
          title={card.about === 'question' ? `${name} ${answered ? 'had' : 'has'} a question for you` : `Started ${name}`}
          answered={card.about === 'question' && answered}
          link={card.sessionId.trim() !== '' ? { to: chatHitHref(card.sessionId), label: 'Open its chat' } : null}
        />
      )
    }
    case 'needs_you':
      return (
        <Card type="needs_you" title={`${card.deptName.trim() === '' ? 'A team' : card.deptName.trim()} has a question for you`} link={ANSWER} answered={answered}>
          {card.text.trim() !== '' && (
            <div className="cc-text">
              <ClampText text={card.text}>{card.text}</ClampText>
            </div>
          )}
          <List items={card.options} />
        </Card>
      )
    case 'approval':
      return (
        <Card type="approval" title={card.question.trim() || 'A decision is waiting for you'} link={ANSWER} answered={answered}>
          <List items={card.impact} label="A yes would" />
          <List items={card.adds} label="It would start" />
        </Card>
      )
    case 'choice':
      return (
        <Card type="choice" title={card.question.trim() || 'A choice is waiting for you'} answered={answered}>
          <List items={card.options} />
        </Card>
      )
    case 'node_approval':
      return <Card type="node_approval" title={card.question.trim() || 'A step is waiting for your yes or no'} link={ANSWER} answered={answered} />
    case 'system_permission':
      return (
        <Card type="system_permission" title={card.label.trim() || 'A step needs a permission of this computer'} link={ANSWER} answered={answered}>
          <List items={card.steps} ordered />
        </Card>
      )
    case 'chart_change': {
      const counts = [
        card.added > 0 ? `${card.added} added` : '',
        card.moved > 0 ? `${card.moved} moved` : '',
        card.archived > 0 ? `${card.archived} archived` : '',
      ].filter(Boolean)
      return (
        <Card type="chart_change" title={card.summary.trim() || 'A change to the org chart'} link={{ to: agentOrgRoute({}), label: 'See the org chart' }}>
          {DECISION_WORD[card.decision] && <div className="cc-meta">{DECISION_WORD[card.decision]}</div>}
          {counts.length > 0 && <div className="cc-meta">{counts.join(', ')}</div>}
          {card.pending && <div className="cc-meta">Waiting for your yes or no.</div>}
        </Card>
      )
    }
    case 'deliverable':
      return (
        <Card type="deliverable" title={card.label.trim() || 'The finished work'} link={card.deptId.trim() !== '' ? { to: teamRoute(card.deptId), label: 'Open the team' } : null}>
          {card.text.trim() !== '' && (
            <div className="cc-text">
              <ClampText text={card.text}>
                <Markdown text={card.text} />
              </ClampText>
            </div>
          )}
          {card.cut && <div className="cc-meta">This report was cut short here.</div>}
          {card.changes && card.changes.files.length === 0 && card.changes.more === 0 && <div className="cc-meta">No files changed.</div>}
          {card.changes && (card.changes.files.length > 0 || card.changes.more > 0) && (
            <>
              <div className="cc-label">Files changed</div>
              <ul className="cc-list cc-files">
                {card.changes.files.map((f, i) => (
                  <li key={i}>
                    <code>{f.path}</code> <span className="cc-meta">{FILE_WORD[f.status] ?? ''}</span>
                  </li>
                ))}
                {card.changes.more > 0 && <li className="cc-meta">and {card.changes.more} more</li>}
              </ul>
            </>
          )}
        </Card>
      )
    case 'answer_sources':
      return (
        <Card type="answer_sources" title="Sources">
          <div className="cc-text">{sourcesSay(card.sources)}</div>
          {card.sources.length > 0 && (
            <ul className="cc-list cc-files">
              {card.sources.map((s, i) => (
                <li key={i}>
                  <code>{s.path}</code> <span className="cc-meta">{sourceSays(s)}</span>
                  {s.quote && <q className="cc-quote">{s.quote}</q>}
                </li>
              ))}
              {card.more > 0 && <li className="cc-meta">and {card.more} more that {card.more === 1 ? 'was' : 'were'} not checked</li>}
            </ul>
          )}
          {card.tried > 0 && (
            <div className="cc-text">
              This answer also tried {card.tried === 1 ? 'once' : `${card.tried} times`} to change something or to reach the web. “Ask only” does not allow that.
            </div>
          )}
          {card.sources.some((s) => s.checked) && <div className="cc-meta">Checked means that the file, the lines and any quoted words are there. It does not mean that the answer is right.</div>}
        </Card>
      )
    case 'atom': {
      const [state, became] = STEP[card.outcome] ?? STEP.closed
      return (
        <div className="cc-step" data-card="atom">
          <Mark state={state} size={15} label={became ? undefined : 'done'} />
          <span className="k-gr k-wrap">
            {card.goal.trim() || 'A step of the work'}
            {became && <span className="k-m">, {became}</span>}
          </span>
        </div>
      )
    }
    default:
      return (
        <div className="cc cc-other" data-card="other">
          Card ({card.name})
        </div>
      )
  }
}
