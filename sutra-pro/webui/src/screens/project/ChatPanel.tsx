/** The project's persistent right-hand chat column. It mounts the shared <LiveChat> (the same
 *  component Start and the node drawer use) for the team chat, and keeps the project's own progress log, which it renders at the end
 *  of the transcript: each line with the face of the step that did it and the time. The project's open questions are drawn at the end too,
 *  each as a decision card (the same question WaitingCards draws on The work tab, answered through the same route), and a Pause /
 *  Continue control sits above the message box. With a session id in the served app it is a live team chat; without one <LiveChat> shows
 *  the handed-in thread read-only and its composer stays closed. */
import type { ReactElement } from 'react'
import { useMemo, useState } from 'react'
import type { ChatThread } from '../../api/types'
import type { ThreadMessage } from '../../api/chat'
import { answerQuestion } from '../../api/attention'
import { answerStepQuestion, pauseProject, type ProjectSnapshot, type StepQuestion } from '../../api/project'
import { LiveChat } from '../../components/chat/LiveChat'
import { ChatControls } from '../../components/chat/ChatControls'
import { chatHitHref } from '../../components/chat/hitlink'
import { Avatar } from '../../components/ui/Avatar'
import { useNavigate } from 'react-router-dom'
import { DecisionCard } from './DecisionCard'
import type { CardAnswer } from './DecisionCard'
import { FINAL, clean, clock } from './projectText'
import { useControl } from './useControl'

/** The options of a step's question as the page draws them: cleaned, none empty, at most 20 (WaitingCards' own cut). */
const optionsOf = (q: StepQuestion): string[] => (q.options ?? []).map(clean).filter(Boolean).slice(0, 20)

/** The project's open questions as decision cards: a button answers with its 1-based option (`POST /api/projects/{id}/questions/{n}/answer`),
 *  the owner's own words go to the chat the question was asked in (`POST /api/chats/{sid}/messages`, when the wire names that chat). */
function ProjectQuestions({ who, projectId, questions, reload }: { who: string; projectId: string; questions: StepQuestion[]; reload: () => void }): ReactElement | null {
  const [sent, setSent] = useState<Record<number, CardAnswer>>({})
  async function run(q: StepQuestion, post: () => Promise<unknown>): Promise<void> {
    setSent((s) => ({ ...s, [q.message_id]: { status: 'pending' } }))
    try {
      await post()
      setSent((s) => ({ ...s, [q.message_id]: { status: 'done' } }))
      reload()
    } catch (err) {
      setSent((s) => ({ ...s, [q.message_id]: { status: 'error', message: err instanceof Error && err.message ? err.message : 'That did not go through.' } }))
    }
  }
  if (questions.length === 0) return null
  return (
    <div className="lc-asks" role="group" aria-label={`${who} has a question for you`}>
      {questions.map((q) => {
        const sid = clean(q.session_id)
        return (
          <DecisionCard
            key={q.message_id}
            messageId={q.message_id}
            who={who}
            question={clean(q.text)}
            options={optionsOf(q)}
            answer={sent[q.message_id] ?? { status: 'idle' }}
            onPick={(i) => void run(q, () => answerStepQuestion(projectId, q.message_id, i + 1))}
            onOwn={sid ? (text) => void run(q, () => answerQuestion(sid, text)) : undefined}
          />
        )
      })}
    </div>
  )
}

export function ChatPanel({
  thread,
  sid,
  deptId,
  snapshot,
  reload,
  onClose,
}: {
  thread: ChatThread
  sid?: string
  deptId?: string
  /** The project's live snapshot: its open questions and whether it can be paused. */
  snapshot?: ProjectSnapshot
  reload?: () => void
  onClose?: () => void
}): ReactElement {
  const navigate = useNavigate()
  const control = useControl(reload ?? (() => undefined))
  const fallback = useMemo<ThreadMessage[]>(
    () => thread.messages.map((m) => ({ id: m.id, role: m.role, who: m.role === 'user' ? 'user' : thread.who, text: m.text, kind: 'text' })),
    [thread.messages, thread.who],
  )
  const p = snapshot?.project
  const final = !p || FINAL.indexOf(p.status) >= 0
  const paused = p?.paused === true && !final
  // a project held for a question about files goes on when that question is answered, not when it is continued
  const held = paused && (snapshot?.cards ?? []).some((c) => clean(c.kind) === 'scope_violation')
  const canPause = !!p && !final && !held && !!reload

  return (
    <LiveChat
      sid={sid}
      variant="team"
      who={thread.who}
      blurb={thread.blurb}
      deptId={deptId}
      fallback={fallback}
      onClose={onClose}
      // carry the matched message id so a search hit lands on that line, not the newest
      onOpenChat={(s, messageId) => navigate(chatHitHref(s, messageId))}
      controls={
        canPause && p ? (
          <ChatControls label={paused ? 'Continue' : 'Pause'} busy={control.busy !== null} error={control.error} onClick={() => control.run('pause', () => pauseProject(p.id, paused))} />
        ) : undefined
      }
    >
      {p && reload && !final && <ProjectQuestions who={thread.who} projectId={p.id} questions={snapshot?.questions ?? []} reload={reload} />}
      {thread.log.length > 0 && (
        <div className="lc-log">
          {thread.log.map((l) => (
            <div key={l.id} className="lc-log-line">
              <Avatar initials={(l.who || thread.who).charAt(0).toUpperCase()} color="var(--accent)" size={20} />
              <span className="lc-log-text">{l.text}</span>
              {clock(l.at) && <time className="lc-log-time">{clock(l.at)}</time>}
            </div>
          ))}
        </div>
      )}
    </LiveChat>
  )
}
