import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { answerQuestion } from '../../api/attention'
import type { ThreadMessage } from '../../api/chat'
import { answerStepQuestion } from '../../api/project'
import type { ProjectSnapshot, StepQuestion } from '../../api/project'
import type { ChatThread } from '../../api/types'
import { Question } from '../../components/ask/Question'
import type { Reply, Sending } from '../../components/ask/Question'
import { splitQuestion } from '../../components/ask/splitQuestion'
import { LiveChat } from '../../components/chat/LiveChat'
import { errorWords } from '../../hooks/useNeedsAnswers'
import { JOB } from '../../lib/faces'
import { decisionOption } from './decisionOptions'
import { FINAL, clean } from './projectText'

/** The options of a team's question as they are drawn: cleaned, none empty, at most 20. */
const optionsOf = (q: StepQuestion): string[] => (q.options ?? []).map(clean).filter(Boolean).slice(0, 20)

/** The chat of a project with several teams, at the right of its page. The open question of a team stands at its foot: an option is answered by its
 *  number (`POST /api/projects/{id}/questions/{n}/answer`), the owner's own words go to the chat it was asked in. */
export function ChatPanel({
  thread,
  sid,
  deptId,
  snapshot,
  reload = () => undefined,
  folded,
  onFold,
}: {
  thread: ChatThread
  sid?: string
  deptId?: string
  snapshot?: ProjectSnapshot
  reload?: () => void
  folded: boolean
  onFold: (folded: boolean) => void
}): ReactElement {
  const [sent, setSent] = useState<Record<number, Sending>>({})
  const [later, setLater] = useState<ReadonlySet<number>>(new Set())
  const fallback = useMemo<ThreadMessage[]>(
    () => thread.messages.map((m) => ({ id: m.id, role: m.role, who: m.role === 'user' ? 'user' : thread.who, text: m.text, kind: 'text' })),
    [thread.messages, thread.who],
  )
  const p = snapshot?.project
  const open = p && !FINAL.includes(p.status) ? (snapshot?.questions ?? []) : []
  const now = open.find((q) => !later.has(q.message_id))

  async function answer(q: StepQuestion, reply: Reply): Promise<void> {
    if (!p) return
    setSent((s) => ({ ...s, [q.message_id]: { status: 'pending' } }))
    try {
      if ('text' in reply) await answerQuestion(clean(q.session_id), reply.text)
      else await answerStepQuestion(p.id, q.message_id, reply.index + 1)
      setSent((s) => ({ ...s, [q.message_id]: { status: 'done' } }))
      reload()
    } catch (err) {
      setSent((s) => ({ ...s, [q.message_id]: { status: 'failed', error: errorWords(err) } }))
    }
  }

  return (
    <LiveChat
      variant="team"
      sid={sid}
      deptId={deptId}
      who={JOB.identity}
      state={now ? 'wait' : 'idle'}
      status={open.length ? 'Waits for you' : 'Nothing needs you'}
      fold={{ folded, onFold }}
      fallback={fallback}
      foot={
        now ? (
          <div className="k-cd ask ch-ask">
            <Question
              key={now.message_id}
              who={{ kind: 'identity', line: `The ${JOB.identity} waits for this.` }}
              {...splitQuestion(clean(now.text))}
              options={optionsOf(now).map((o) => {
                const { label, note, recommended } = decisionOption(o)
                return { label, note, suggested: recommended }
              })}
              own={clean(now.session_id) ? 'Or type your own answer' : undefined}
              sending={sent[now.message_id]}
              onAnswer={(reply) => void answer(now, reply)}
              onLater={() => setLater((s) => new Set([...s, now.message_id]))}
            />
          </div>
        ) : undefined
      }
    />
  )
}
