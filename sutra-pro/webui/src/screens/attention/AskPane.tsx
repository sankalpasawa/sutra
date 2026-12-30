import type { ReactElement, ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { raiseFromText } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import { fetchProjectSnapshot } from '../../api/project'
import type { Outbox } from '../../api/teamDocs'
import { NeedsQuestion } from '../../components/ask/NeedsQuestion'
import { Kbd } from '../../components/ui/controls'
import { Wf } from '../../components/ui/lists'
import type { CardHandlers } from '../../hooks/useNeedsAnswers'
import { askedAt, askedBy } from './entries'
import { useRunFacts } from './useRunFacts'

const usd = (n: number): string => `$${n.toFixed(2)}`

/** One open question with everything there is to decide it by, and under it what your answer sets going. */
export function AskPane({ item, card, onLater }: { item: NeedsYouItem; card: CardHandlers; onLater?: () => void }): ReactElement {
  const facts = useRunFacts(item.kind === 'question' ? item.deptId : null)
  const by = askedBy(item)
  const money = raiseFromText(item.text) !== null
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
        show={{ to: askedAt(item) }}
        sending={card.answer}
        onOption={card.onOption}
        onDecide={card.onDecide}
        onSend={card.onSend}
        onLater={onLater}
      >
        {item.approval?.about === 'system' && <Steps projectId={item.approval.projectId} item={item.approval.item} />}
        {facts?.outbox && <GoesOut box={facts.outbox} />}
      </NeedsQuestion>
      <Then>
        {facts?.outbox ? (
          <>
            <b>When you say yes:</b> {facts.outbox.total === 1 ? 'one message goes' : `${facts.outbox.total} messages go`} out. Until then nothing leaves this computer.
          </>
        ) : money && facts?.usd ? (
          <>
            <b>Spent so far:</b> {usd(facts.usd.used)}
            {facts.usd.limit !== null && ` of ${usd(facts.usd.limit)}`}, at API prices. Nothing is billed.
          </>
        ) : item.approval ? (
          <>
            <b>When you answer:</b> {by} goes on.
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

const Then = ({ children }: { children: ReactNode }): ReactElement => <p className="k-cd k-t13 k-f2 at-then">{children}</p>

/** The keys that work on this page: `options` is how many the open question has, null when no question is open. */
export const Keys = ({ options }: { options: number | null }): ReactElement => (
  <p className="k-row k-t12 k-m at-keys">
    <Kbd>↑</Kbd>
    <Kbd>↓</Kbd>
    <span>another one{options !== null && ','}</span>
    {options !== null && options > 0 && (
      <>
        {Array.from({ length: Math.min(options, 9) }, (_, i) => (
          <Kbd key={i}>{i + 1}</Kbd>
        ))}
        <span>choose,</span>
      </>
    )}
    {options !== null && (
      <>
        <Kbd>Enter</Kbd>
        <span>answer</span>
      </>
    )}
  </p>
)

/** Who gets a message if you say yes, by what, and how many. */
function GoesOut({ box }: { box: Outbox }): ReactElement {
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
