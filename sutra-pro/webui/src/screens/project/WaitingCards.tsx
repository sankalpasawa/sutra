import type { ReactElement } from 'react'
import {
  answerApproval,
  answerStepQuestion,
  systemCheck,
  systemSkip,
  type ApprovalDecision,
  type ProjectSnapshot,
} from '../../api/project'
import { ANSWERS, REVIEW_ANSWERS, clean, word } from './projectText'
import { useControl } from './useControl'

const APPROVAL_TOKENS: ApprovalDecision[] = ['allow_once', 'allow_project', 'deny']
const isApprovalToken = (o: string): o is ApprovalDecision => (APPROVAL_TOKENS as string[]).includes(o)
/** The two answers a system-permission card takes; any other option is not drawn (as with approvals). */
const SYSTEM_TOKENS = ['check_again', 'skip'] as const
type SystemToken = (typeof SYSTEM_TOKENS)[number]
const isSystemToken = (o: string): o is SystemToken => (SYSTEM_TOKENS as readonly string[]).includes(o)

/** "Waiting for you" (project_view.js `cardsHtml`): every open approval, every permission your
 *  computer must allow, and every question a step's own team asked — each with its answers as
 *  buttons, the same words wherever the owner answers. Nothing is shown when nothing waits. */
export function WaitingCards({
  projectId,
  snapshot,
  reload,
}: {
  projectId: string
  snapshot: ProjectSnapshot
  reload: () => void
}): ReactElement | null {
  const { busy, error, run } = useControl(reload)
  const cards = snapshot.cards ?? []
  const system = snapshot.system_cards ?? []
  const questions = snapshot.questions ?? []
  if (cards.length === 0 && system.length === 0 && questions.length === 0) return null

  return (
    <section className="pw-wait" aria-labelledby="pw-wait-h">
      <h2 id="pw-wait-h">Waiting for you</h2>
      {error && (
        <p className="pw-err" role="alert">
          {error}
        </p>
      )}
      <div className="pw-cards">
        {cards.map((c) => {
          const words = c.kind === 'review' ? { ...ANSWERS, ...REVIEW_ANSWERS } : ANSWERS
          const options = (c.options ?? []).map(clean).filter(isApprovalToken)
          return (
            <div key={c.approval_id} className="pw-card" data-kind={clean(c.kind)}>
              <p className="pw-q">{clean(c.question)}</p>
              <div className="pw-opts">
                {options.map((o) => {
                  const key = `${c.approval_id}:${o}`
                  return (
                    <button
                      key={o}
                      type="button"
                      className={o === 'deny' ? 'pw-opt pw-opt-no' : 'pw-opt'}
                      disabled={busy !== null}
                      onClick={() => run(key, () => answerApproval(projectId, c.approval_id, o))}
                    >
                      {busy === key ? 'Sending…' : word(words, o, o)}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}

        {system.map((c) => {
          const steps = (c.steps ?? []).map(clean).filter(Boolean)
          const affects = (c.affects ?? []).map(clean).filter(Boolean)
          const options = (c.options && c.options.length ? c.options : [...SYSTEM_TOKENS]).map(clean).filter(isSystemToken)
          return (
            <div key={c.approval_id} className="pw-card" data-kind="system_permission">
              <p className="pw-q">{clean(c.label) || 'Your computer must allow something first.'}</p>
              {steps.length > 0 && (
                <ol className="pw-card-steps">
                  {steps.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ol>
              )}
              {affects.length > 0 && (
                <p className="pw-note">This holds up: {affects.join(', ')}. The other steps go on.</p>
              )}
              <div className="pw-opts">
                {options.map((o) => {
                  const key = `${c.approval_id}:${o}`
                  const act = o === 'skip' ? () => systemSkip(projectId, clean(c.item)) : () => systemCheck(projectId, clean(c.item))
                  return (
                    <button
                      key={o}
                      type="button"
                      className="pw-opt"
                      disabled={busy !== null}
                      onClick={() => run(key, act)}
                    >
                      {busy === key ? 'Sending…' : word(ANSWERS, o, o)}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}

        {questions.map((q) => {
          const options = (q.options ?? []).map(clean).filter(Boolean).slice(0, 20)
          return (
            <div key={`q-${q.message_id}`} className="pw-card" data-kind="step_question">
              <p className="pw-q">{clean(q.text)}</p>
              {options.length > 0 ? (
                <div className="pw-opts">
                  {options.map((text, i) => {
                    const key = `q${q.message_id}:${i + 1}`
                    const label = text.length > 160 ? text.slice(0, 159) + '…' : text
                    return (
                      <button
                        key={i}
                        type="button"
                        className="pw-opt"
                        disabled={busy !== null}
                        onClick={() => run(key, () => answerStepQuestion(projectId, q.message_id, i + 1))}
                      >
                        {busy === key ? 'Sending…' : label}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="pw-note">Answer it in that team’s chat.</p>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
