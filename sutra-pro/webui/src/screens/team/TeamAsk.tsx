import { useCallback, useEffect, useState } from 'react'
import type { FormEvent, ReactElement } from 'react'
import { LIVE } from '../../api/config'
import { subscribeEvents } from '../../api/events'
import { answerQuestion, cardOptions, decideCard, decideSession, fetchNeedsYou, optionText, questionBody } from '../../api/attention'
import type { NeedsYouItem } from '../../api/attention'
import { ClampText } from '../../components/ui/ClampText'
import '../../styles/team-chat.css'

/** The stream frames that can add or remove a question of this team. */
const ASK_EVENTS: ReadonlySet<string> = new Set(['needs_you.changed', 'chat.message', 'server.resync'])
const ASK_TOPICS = ['needs_you', 'chat', 'server']

type Sent = { status: 'pending' } | { status: 'done' } | { status: 'error'; message: string }

/** What waits on the owner from one team: `GET /api/needs-you` rows whose `dept_id` is this team, read again on the stream frames
 *  above and after an answer. Outside the served app nothing is read. */
function useTeamAsks(deptId: string): { items: NeedsYouItem[]; reload: () => void } {
  const [items, setItems] = useState<NeedsYouItem[]>([])
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    if (!LIVE) return
    let alive = true
    fetchNeedsYou()
      .then((rows) => alive && setItems(rows.filter((r) => r.deptId === deptId)))
      .catch(() => undefined) // a failed refresh keeps what is shown
    return () => {
      alive = false
    }
  }, [deptId, tick])

  useEffect(
    () =>
      subscribeEvents((e) => {
        if (ASK_EVENTS.has(e.type)) reload()
      }, ASK_TOPICS),
    [reload],
  )
  return { items, reload }
}

/** Asha's open questions, at the end of her chat: the question, its suggested answers as buttons, and a box for the owner's own
 *  words. An answer is posted to the chat the question belongs to (`item.sessionId`), exactly as the Attention page does. */
export function TeamAsk({ deptId, disabled = false }: { deptId: string; disabled?: boolean }): ReactElement | null {
  const { items, reload } = useTeamAsks(deptId)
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
