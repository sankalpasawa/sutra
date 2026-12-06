import { useState } from 'react'
import type { FormEvent, ReactElement } from 'react'
import { answerQuestion, cardOptions, decideCard, decideSession, optionText, questionBody } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import { ClampText } from '../../components/ui/ClampText'
import type { TeamAskList } from './useTeamAsks'
import '../../styles/team-chat.css'

type Sent = { status: 'pending' } | { status: 'done' } | { status: 'error'; message: string }

/** Asha's open questions, at the end of her chat: the question, its suggested answers as buttons, and a box for the owner's own
 *  words. An answer is posted to the chat the question belongs to (`item.sessionId`), exactly as the Attention page does. The
 *  questions are the page's own read of the team's open items (useTeamAsks), so the status line and this chat never disagree. */
export function TeamAsk({ asks: { items, reload }, disabled = false }: { asks: TeamAskList; disabled?: boolean }): ReactElement | null {
  const [sent, setSent] = useState<Record<number, Sent>>({})
  const [drafts, setDrafts] = useState<Record<number, string>>({})

  async function run(item: NeedsYouItem, post: () => Promise<void>): Promise<void> {
    setSent((s) => ({ ...s, [item.messageId]: { status: 'pending' } }))
    try {
      await post()
      setSent((s) => ({ ...s, [item.messageId]: { status: 'done' } }))
      setDrafts((d) => ({ ...d, [item.messageId]: '' }))
      reload()
    } catch (err) {
      setSent((s) => ({ ...s, [item.messageId]: { status: 'error', message: err instanceof Error && err.message ? err.message : 'That did not go through.' } }))
    }
  }

  if (items.length === 0) return null
  return (
    <div className="team-asks" aria-label="Asha has a question for you">
      {items.map((item) => {
        const st = sent[item.messageId]
        const busy = st?.status === 'pending'
        const done = st?.status === 'done'
        const opts = cardOptions(item)
        const draft = drafts[item.messageId] ?? ''
        const card = item.kind !== 'question'
        const off = disabled || busy
        return (
          <article key={item.messageId} className="team-ask-card" data-msg={item.messageId}>
            <p className="team-ask-tag">{item.kind === 'approval' ? 'Needs your OK' : 'Quick question'}</p>
            <ClampText className="team-ask-q" text={questionBody(item.text) || 'Needs your input'} />
            {st?.status === 'error' && (
              <p className="team-ask-note bad" role="alert">
                {st.message}
              </p>
            )}
            {done ? (
              <p className="team-ask-note" role="status">
                Answer sent. The team is picking it up.
              </p>
            ) : (
              <>
                {opts.length > 0 && (
                  <div className="team-ask-opts">
                    {opts.map((o, i) => (
                      <button
                        key={`${i}:${o.send}`}
                        type="button"
                        className="btn"
                        disabled={off}
                        onClick={() =>
                          void run(item, () => (card ? decideCard(decideSession(item), item.messageId, o.send) : answerQuestion(item.sessionId, optionText(i))))
                        }
                      >
                        <span className="trunc">{o.label}</span>
                      </button>
                    ))}
                  </div>
                )}
                {!card && (
                  <form
                    className="team-ask-own tb"
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault()
                      if (draft.trim() !== '' && !off) void run(item, () => answerQuestion(item.sessionId, draft.trim()))
                    }}
                  >
                    <input
                      className="team-ask-input"
                      aria-label="Your answer"
                      placeholder="Or say it in your own words…"
                      value={draft}
                      disabled={off}
                      onChange={(e) => setDrafts((d) => ({ ...d, [item.messageId]: e.target.value }))}
                    />
                    <button type="submit" className="btn primary ctl" disabled={off || draft.trim() === ''}>
                      <span className="lbl">Send</span>
                    </button>
                  </form>
                )}
              </>
            )}
          </article>
        )
      })}
    </div>
  )
}
