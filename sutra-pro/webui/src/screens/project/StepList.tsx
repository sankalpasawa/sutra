import type { ReactElement } from 'react'
import { nodeName, stopNode, type ProjectNode, type ProjectSnapshot } from '../../api/project'
import { ACTIVE, STATE_WORDS, clean, sentence, stopWords, usedWords, word } from './projectText'
import { useControl } from './useControl'

/** The per-step detail list (project_view.js `stepsHtml`): each step's plain-word state, its
 *  attempt, what it used (calls / minutes / about $), what it starts after, which steps it shares
 *  files with, the files it may change, why it did not finish, and a Stop button while it runs. */
export function StepList({
  snapshot,
  reload,
}: {
  snapshot: ProjectSnapshot
  reload: () => void
}): ReactElement | null {
  const { busy, error, run } = useControl(reload)
  const nodes = (snapshot.nodes ?? []).filter((n) => n.role !== 'planner')
  if (nodes.length === 0) return null

  const byId = new Map(nodes.map((n) => [n.id, n] as [string, ProjectNode]))
  const asking: Record<string, boolean> = {}
  for (const q of snapshot.questions ?? []) asking[q.node_id] = true

  return (
    <section className="pw-steps-sec" aria-labelledby="pw-steps-h">
      <h2 id="pw-steps-h">Each step</h2>
      {error && (
        <p className="pw-err" role="alert">
          {error}
        </p>
      )}
      <ul className="pw-steps">
        {nodes.map((n) => {
          const after = (n.depends_on ?? []).map((id) => byId.get(id)).filter(Boolean).map((x) => nodeName(x))
          const waits = (snapshot.edges ?? [])
            .filter((e) => e.kind === 'conflict' && e.to === n.id && byId.has(e.from))
            .map((e) => nodeName(byId.get(e.from)))
          const files = (n.scope ?? []).map(clean).filter(Boolean)
          const used = usedWords(n)
          const fail = clean(n.failure_reason)
          const active = ACTIVE.indexOf(n.state) >= 0
          return (
            <li key={n.id} className="pw-step" data-state={clean(n.state)}>
              <div className="pw-step-top">
                <b className="pw-step-name">{nodeName(n)}</b>
                <span className="pw-state">{asking[n.id] ? 'Waiting for your answer' : word(STATE_WORDS, n.state, '')}</span>
                {(n.attempt ?? 1) > 1 && <span className="pw-note">(try {n.attempt})</span>}
              </div>
              {used && <span className="pw-note pw-used">{used}</span>}
              {after.length > 0 && <span className="pw-note">Starts after: {after.join(', ')}</span>}
              {waits.length > 0 && <span className="pw-note">Shares files with, so waits for: {waits.join(', ')}</span>}
              {files.length > 0 && <span className="pw-note">May change: {files.join(', ')}</span>}
              {fail && <span className="pw-why">{sentence(stopWords(fail, snapshot.project))}</span>}
              {active && (
                <button
                  type="button"
                  className="pw-opt pw-opt-no pw-step-stop"
                  disabled={busy !== null}
                  onClick={() => run(n.id, () => stopNode(n.id))}
                >
                  {busy === n.id ? 'Stopping…' : 'Stop this step'}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
