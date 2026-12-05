import { useState } from 'react'
import type { ReactElement } from 'react'
import type { TeamAgent } from '../../api/chat'
import { deptOf, nodeName, stopNode, type ProjectNode, type ProjectSnapshot } from '../../api/project'
import { AgentSessionPanel } from '../../components/session/AgentSessionPanel'
import { Fold } from '../../components/ui/Fold'
import { Icon } from '../../components/ui/Icon'
import { useDisclosure } from '../../hooks/useDisclosure'
import { StepAgents } from './StepAgents'
import { ACTIVE, STATE_WORDS, clean, sentence, stopWords, usedWords, word } from './projectText'
import { useControl } from './useControl'

/** One step. Its row opens (closed on first paint) onto the agents of its run: nothing is read until it is opened. */
function Step({
  n,
  snapshot,
  byId,
  asking,
  anyBusy,
  stopping,
  onStop,
  onPick,
  picked,
}: {
  n: ProjectNode
  snapshot: ProjectSnapshot
  byId: Map<string, ProjectNode>
  asking: boolean
  /** a control is working: every Stop button waits */
  anyBusy: boolean
  /** this step's own Stop is working */
  stopping: boolean
  onStop: () => void
  onPick: (a: TeamAgent) => void
  picked: string | undefined
}): ReactElement {
  const d = useDisclosure()
  const after = (n.depends_on ?? []).map((id) => byId.get(id)).filter(Boolean).map((x) => nodeName(x))
  const waits = (snapshot.edges ?? [])
    .filter((e) => e.kind === 'conflict' && e.to === n.id && byId.has(e.from))
    .map((e) => nodeName(byId.get(e.from)))
  const files = (n.scope ?? []).map(clean).filter(Boolean)
  const used = usedWords(n)
  const fail = clean(n.failure_reason)
  const active = ACTIVE.indexOf(n.state) >= 0
  return (
    <li className="pw-step" data-state={clean(n.state)} data-open={d.open ? 'true' : 'false'}>
      <button type="button" className="pw-step-top pw-step-head" {...d.buttonProps}>
        <span className="pw-step-chev" aria-hidden="true">
          <Icon name="chevron" size={14} />
        </span>
        <b className="pw-step-name" title={nodeName(n)}>
          {nodeName(n)}
        </b>
        <span className="pw-state">{asking ? 'Waiting for your answer' : word(STATE_WORDS, n.state, '')}</span>
        {(n.attempt ?? 1) > 1 && <span className="pw-note">(try {n.attempt})</span>}
      </button>
      {used && <span className="pw-note pw-used">{used}</span>}
      {after.length > 0 && <span className="pw-note">Starts after: {after.join(', ')}</span>}
      {waits.length > 0 && <span className="pw-note">Shares files with, so waits for: {waits.join(', ')}</span>}
      {files.length > 0 && <span className="pw-note">May change: {files.join(', ')}</span>}
      {fail && <span className="pw-why">{sentence(stopWords(fail, snapshot.project))}</span>}
      {active && (
        <button type="button" className="pw-opt pw-opt-no pw-step-stop" disabled={anyBusy} onClick={onStop}>
          {stopping ? 'Stopping…' : 'Stop this step'}
        </button>
      )}
      <Fold open={d.open}>
        <div id={d.panelProps.id} role="region" aria-labelledby={d.panelProps['aria-labelledby']} className="pw-step-body">
          <StepAgents taskId={n.task_id} stamp={n.state} onPick={onPick} selectedSession={picked} />
        </div>
      </Fold>
    </li>
  )
}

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
  const [opened, setOpened] = useState<TeamAgent | null>(null)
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
        {nodes.map((n) => (
          <Step
            key={n.id}
            n={n}
            snapshot={snapshot}
            byId={byId}
            asking={asking[n.id] === true}
            anyBusy={busy !== null}
            stopping={busy === n.id}
            onStop={() => run(n.id, () => stopNode(n.id))}
            onPick={setOpened}
            picked={opened?.session_id}
          />
        ))}
      </ul>
      {opened && <AgentSessionPanel agent={opened} deptId={deptOf(snapshot)} onClose={() => setOpened(null)} />}
    </section>
  )
}
