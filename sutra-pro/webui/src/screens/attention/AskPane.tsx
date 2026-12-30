import type { ReactElement, ReactNode } from 'react'
import { useEffect, useState } from 'react'
import type { NeedsYouItem } from '../../api/attention'
import { fetchImpact } from '../../api/org'
import { ORG_SESSION_ID } from '../../api/orgChat'
import { fetchProjectSnapshot } from '../../api/project'
import type { Outbox } from '../../api/teamDocs'
import { Deadline } from '../../components/ask/Deadline'
import { NeedsQuestion } from '../../components/ask/NeedsQuestion'
import { Button, LinkButton } from '../../components/ui/Button'
import { Kbd } from '../../components/ui/controls'
import { Wf } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import type { CardHandlers } from '../../hooks/useNeedsAnswers'
import { money } from '../../lib/money'
import { useRead } from '../../hooks/useRead'
import { askedAt, askedBy, asksMoney, receivers, sendsOut } from './entries'
import { useRunFacts } from './useRunFacts'
import { useWhose } from './useWhose'


/** One open question with everything there is to decide it by, and under it what your answer sets going. Nothing is chosen for you before the run was read:
 *  a yes that sends something is never one press away while nobody can say who gets it. */
export function AskPane({ item, card, onLater }: { item: NeedsYouItem; card: CardHandlers; onLater?: () => void }): ReactElement {
  const { facts, failed, again } = useRunFacts(item.kind === 'question' ? item.deptId : null)
  const impact = useRead(async () => (item.changeId ? fetchImpact(item.changeId) : null), item.changeId ?? '')
  const whose = useWhose(), permission = item.approval
  const by = item.kind === 'question' ? whose(item, true) : permission?.step || askedBy(item)
  const box = facts?.outbox && facts.outbox !== 'unread' ? facts.outbox : null
  // the words of the question say it before the run is read, so the answers never move under the pointer
  const sends = facts ? facts.outbox !== null : sendsOut(item)
  const yes = impact.read.status === 'ready' ? impact.read.data : null
  return (
    <>
      <NeedsQuestion
        item={item}
        big
        from={
          <>
            {by}
            {facts?.waits && (
              <>
                , <Wf tag={facts.waits.tag} name={facts.waits.name} />
              </>
            )}
          </>
        }
        of={permission?.step ? permission.title : undefined}
        show={{ to: askedAt(item) }}
        sending={card.answer}
        unsure={item.kind === 'question' && item.deptId !== null && (!facts || facts.outbox === 'unread')}
        noYes={yes?.refused}
        onOption={card.onOption}
        onDecide={card.onDecide}
        onSend={card.onSend}
        onLater={onLater}
      >
        {permission?.about === 'system' && <Steps projectId={permission.projectId} item={permission.item} />}
        {(box ?? (sends && !facts && !failed)) && <GoesOut box={box} rows={receivers(item)} />}
        {failed && <Unread text="What the team is doing could not be read." onAgain={again} />}
        {facts?.outbox === 'unread' && <Unread text="Who gets it could not be read." onAgain={again} />}
        {impact.read.status === 'failed' && <Unread text="What a yes does could not be read." onAgain={impact.again} />}
        {yes && yes.lines.length > 0 && (
          <section className="at-out" aria-label={yes.refused ? 'Why it cannot be done now' : 'What a yes does'}>
            <ul>
              {yes.lines.map((l) => (
                <li key={l} className="k-wrap">
                  {l}
                </li>
              ))}
            </ul>
          </section>
        )}
        {yes?.taken && (
          <span className="k-row">
            <LinkButton to={`/chat/${ORG_SESSION_ID}`}>Give it another name in the chat</LinkButton>
          </span>
        )}
      </NeedsQuestion>
      <Then>
        {box ? (
          <>
            <b>When you say yes:</b> {box.total === 1 ? 'one message goes' : `${box.total} messages go`} out. Until then nothing leaves this computer.
          </>
        ) : sends ? (
          <>
            <b>When you say yes:</b> messages go out.{(facts || failed) && ' Look at who gets them first.'} Until then nothing leaves this computer.
          </>
        ) : asksMoney(item) && facts?.usd ? (
          <>
            <b>Spent so far:</b> {money(facts.usd.used)}
            {facts.usd.limit !== null && ` of ${money(facts.usd.limit)}`}, at API prices. Nothing is billed.
          </>
        ) : permission ? (
          <Deadline of={permission} />
        ) : yes?.refused ? (
          <>
            <b>It cannot be done as things are.</b> “No” puts the question away, and nothing changes.
          </>
        ) : item.kind === 'approval' ? (
          <>
            <b>When you say yes:</b> the change is made. Until then the teams stay as they are.
          </>
        ) : (
          <>
            <b>When you answer:</b> {by} goes on{facts && facts.total > 0 ? `. ${facts.built} of ${facts.total} workflows are built.` : ' with your words.'}
          </>
        )}
      </Then>
    </>
  )
}

const Unread = ({ text, onAgain }: { text: string; onAgain: () => void }): ReactElement => (
  <p className="k-row k-t14 at-unread" role="alert">
    <Mark state="stop" size={15} />
    <span className="k-gr">{text}</span>
    <Button small onClick={onAgain}>
      Try again
    </Button>
  </p>
)

const Then = ({ children }: { children: ReactNode }): ReactElement => <p className="k-cd k-t13 k-f2 at-then">{children}</p>

/** The keys that work on this page: `options` is how many the open question has, null when no question is open. Enter answers what you chose or wrote, and no
 *  suggestion. */
export const Keys = ({ options }: { options: number | null }): ReactElement => (
  <p className="k-row k-t12 k-m at-keys">
    <Kbd>↑</Kbd>
    <Kbd>↓</Kbd>
    <span>another one{options !== null && ','}</span>
    {options !== null && options > 0 && Array.from({ length: Math.min(options, 9) }, (_, i) => <Kbd key={i}>{i + 1}</Kbd>)}
    {options !== null && (
      <>
        <span>{options > 0 ? 'choose, then' : 'write, then'}</span>
        <Kbd>Enter</Kbd>
        <span>answers</span>
      </>
    )}
  </p>
)

/** Who gets a message if you say yes, by what, and how many. While it is read (`box` is null), grey lines keep its place. */
function GoesOut({ box, rows }: { box: Outbox | null; rows: number }): ReactElement {
  if (!box)
    return (
      <section className="at-out" role="status" aria-label="Reading who gets it">
        <ul aria-hidden>
          {Array.from({ length: rows }, (_, i) => (
            <li key={i}>
              <span className="k-sk k-gr" />
            </li>
          ))}
        </ul>
      </section>
    )
  return (
    <section className="at-out" aria-label="What goes out">
      <ul>
        {box.lines.map((l, i) => (
          <li key={i}>
            <span className="k-gr k-ell" title={l.to}>
              {l.to}
            </span>
            <span className="k-m">
              {l.via}
              {l.count > 1 && `, ${l.count} messages`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** What to press on this computer before the project can go on. */
function Steps({ projectId, item }: { projectId: string; item: string }): ReactElement | null {
  const [card, setCard] = useState<{ label: string; steps: string[]; affects: string[] } | null>(null)
  useEffect(() => {
    let alive = true
    fetchProjectSnapshot(projectId).then(
      (s) => {
        const found = (s.system_cards ?? []).find((c) => c.item === item)
        if (alive && found) setCard({ label: found.label ?? '', steps: found.steps ?? [], affects: found.affects ?? [] })
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [projectId, item])
  if (!card) return null
  return (
    <div className="k-t14 at-steps">
      {card.label && <p className="k-b5">{card.label}</p>}
      <ol>
        {card.steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {card.affects.length > 0 && <p className="k-t13 k-m">This holds up {card.affects.join(', ')}. The other steps go on.</p>}
    </div>
  )
}
