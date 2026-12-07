/** ChatCardView — a stored `card` message drawn as a read-only summary (the old UI drew nine card types:
 *  chat_view.js 485-492; the semantics are copied, not the code). Nothing here writes: answering stays on the Attention
 *  screen, so a card that asks something links there. Links are React Router `<Link to>` built from lib/routes.ts
 *  (and hitlink.ts for a chat); a card whose link has no target draws none. A card of an unknown type is a muted
 *  "Card (<type>)" line, never blank. The words come from api/chatCards.ts `parseCard`, which has already made every
 *  field a plain string. */
import type { ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { ChatCard } from '../../api/chatCards'
import { agentOrgRoute, projectRoute, teamRoute } from '../../lib/routes'
import { isSandboxRefusal } from '../../lib/sandboxRefusal'
import { SandboxCard } from '../sandbox/SandboxCard'
import { ClampText } from '../ui/ClampText'
import { Markdown } from './markdown'
import { chatHitHref } from './hitlink'
import '../../styles/chat-cards.css'

const ATTENTION_ROUTE = '/attention'

const STATUS_WORD: Record<string, string> = {
  blocked: 'Blocked',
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

/** Where a task or done card opens: its project's page, else its team's. */
function workLink(projectId: string, deptId: string): { to: string; label: string } | null {
  if (projectId.trim() !== '') return { to: projectRoute(projectId), label: 'Open the project' }
  if (deptId.trim() !== '') return { to: teamRoute(deptId), label: 'Open the team' }
  return null
}

function List({ items, ordered = false, label }: { items: string[]; ordered?: boolean; label?: string }): ReactElement | null {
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

function Card({ type, title, link, children }: { type: string; title: string; link?: { to: string; label: string } | null; children?: ReactNode }): ReactElement {
  return (
    <div className="cc" data-card={type}>
      <div className="cc-title">{title}</div>
      {children}
      {link && (
        <Link className="cc-link" to={link.to}>
          {link.label}
        </Link>
      )}
    </div>
  )
}

export function ChatCardView({ card }: { card: ChatCard }): ReactElement {
  switch (card.type) {
    case 'task':
      return (
        <Card type="task" title={`${team(card.deptName)} is on it`} link={workLink(card.projectId, card.deptId)}>
          {card.title && <div className="cc-text">{card.title}</div>}
          {STATUS_WORD[card.status] && <div className="cc-meta">{STATUS_WORD[card.status]}</div>}
        </Card>
      )
    case 'done':
      return (
        <Card type="done" title={doneHeadline(card.deptName, card.status)} link={workLink(card.projectId, card.deptId)}>
          {card.title && <div className="cc-text">{card.title}</div>}
          {card.outcome.trim() !== '' && (
            <div className="cc-text">
              <ClampText text={card.outcome}>{card.outcome}</ClampText>
            </div>
          )}
          {isSandboxRefusal(card.outcome) && <SandboxCard />}
        </Card>
      )
    case 'team_chat': {
      const name = card.name.trim() === '' ? 'A team' : card.name.trim()
      return (
        <Card
          type="team_chat"
          title={card.about === 'question' ? `${name} has a question for you` : `Started ${name}`}
          link={card.sessionId.trim() !== '' ? { to: chatHitHref(card.sessionId), label: 'Open its chat' } : null}
        />
      )
    }
    case 'needs_you':
      return (
        <Card type="needs_you" title={`${card.deptName.trim() === '' ? 'A team' : card.deptName.trim()} has a question for you`} link={{ to: ATTENTION_ROUTE, label: 'Answer in Attention' }}>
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
        <Card type="approval" title={card.question.trim() || 'A decision is waiting for you'} link={{ to: ATTENTION_ROUTE, label: 'Answer in Attention' }}>
          <List items={card.options} />
          <List items={card.impact} label="A yes would" />
          <List items={card.adds} label="It would start" />
        </Card>
      )
    case 'choice':
      return (
        <Card type="choice" title={card.question.trim() || 'A choice is waiting for you'} link={{ to: ATTENTION_ROUTE, label: 'Answer in Attention' }}>
          <List items={card.options} />
        </Card>
      )
    case 'node_approval':
      return (
        <Card type="node_approval" title={card.question.trim() || 'A step is waiting for your yes or no'} link={{ to: ATTENTION_ROUTE, label: 'Answer in Attention' }}>
          <List items={card.options} />
        </Card>
      )
    case 'system_permission':
      return (
        <Card type="system_permission" title={card.label.trim() || 'A step needs a permission of this computer'} link={{ to: ATTENTION_ROUTE, label: 'Answer in Attention' }}>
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
      return <Card type="answer_sources" title={`Sources: ${card.checked} checked, ${card.missing} could not be found`} />
    case 'atom':
      return (
        <Card type="atom" title={card.label.trim() || 'A step of the work'}>
          {card.goal.trim() !== '' && <div className="cc-text">{card.goal}</div>}
          {card.rows.length > 0 && (
            <dl className="cc-rows">
              {card.rows.map((r, i) => (
                <div key={i}>
                  <dt>{r.label}</dt>
                  <dd>{r.text}</dd>
                </div>
              ))}
            </dl>
          )}
        </Card>
      )
    default:
      return (
        <div className="cc cc-other" data-card="other">
          Card ({card.name})
        </div>
      )
  }
}
