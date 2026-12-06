import { useState } from 'react'
import type { ReactElement } from 'react'
import { answerQuestion, cardOptions, decideCard, decideSession, optionText, questionBody } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import { DecisionCard } from '../project/DecisionCard'
import type { CardAnswer } from '../project/DecisionCard'
import type { TeamAskList } from './useTeamAsks'
import '../../styles/team-chat.css'

/** The line under an approval's question: what a yes would start (the chart change's own `adds`). Nothing for any other question. */
export function askSummary(item: Pick<NeedsYouItem, 'kind' | 'adds'>): string {
  const names = (item.adds ?? []).map((a) => a.name).filter(Boolean)
  return item.kind === 'approval' && names.length > 0 ? `A yes starts ${names.join(', ')}.` : ''
}

/** Asha's open questions, at the end of her chat, each a decision card ("ASHA NEEDS YOU"): the question, its suggested answers as
 *  buttons (the recommended one highlighted), a box for the owner's own words and "Answer later". An answer is posted to the chat the
 *  question belongs to (`item.sessionId`), exactly as the Attention page does. The questions are the page's own read of the team's
 *  open items (useTeamAsks), so the status line, the banner and this chat never disagree. */
export function TeamAsk({ asks: { items, reload }, disabled = false }: { asks: TeamAskList; disabled?: boolean }): ReactElement | null {
  const [sent, setSent] = useState<Record<number, CardAnswer>>({})

  async function run(item: NeedsYouItem, post: () => Promise<void>): Promise<void> {
    setSent((s) => ({ ...s, [item.messageId]: { status: 'pending' } }))
    try {
      await post()
      setSent((s) => ({ ...s, [item.messageId]: { status: 'done' } }))
      reload()
    } catch (err) {
      setSent((s) => ({ ...s, [item.messageId]: { status: 'error', message: err instanceof Error && err.message ? err.message : 'That did not go through.' } }))
    }
  }

  if (items.length === 0) return null
  return (
    <div className="team-asks" role="group" aria-label="Asha has a question for you">
      {items.map((item) => {
        const opts = cardOptions(item)
        const card = item.kind !== 'question'
        // the wire's own words carry the marks a card reads (recommended, adds); the default Approve / Not now are already plain
        const shown = item.options.length > 0 ? opts.map((o) => o.send) : opts.map((o) => o.label)
        return (
          <DecisionCard
            key={item.messageId}
            messageId={item.messageId}
            who="Asha"
            tag={item.kind === 'approval' ? 'Needs your OK' : 'Quick question'}
            question={questionBody(item.text)}
            summary={askSummary(item)}
            options={shown}
            answer={sent[item.messageId] ?? { status: 'idle' }}
            disabled={disabled}
            onPick={(i) => void run(item, () => (card ? decideCard(decideSession(item), item.messageId, opts[i].send) : answerQuestion(item.sessionId, optionText(i))))}
            onOwn={card ? undefined : (text) => void run(item, () => answerQuestion(item.sessionId, text))}
          />
        )
      })}
    </div>
  )
}
