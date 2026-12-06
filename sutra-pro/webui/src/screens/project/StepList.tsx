import { useState } from 'react'
import type { ReactElement } from 'react'
import type { TeamAgent } from '../../api/chat'
import { deptOf, nodeName, stopNode, type AuditRow, type ProjectNode, type ProjectSnapshot } from '../../api/project'
import { Fold } from '../../components/ui/Fold'
import { Icon } from '../../components/ui/Icon'
import { useDisclosure } from '../../hooks/useDisclosure'
import { AgentRecord } from './AgentRecord'
import { StepAgents } from './StepAgents'
import { StepStory } from './StepStory'
import { ACTIVE, STATE_WORDS, clean, sentence, stopWords, usedWords, word } from './projectText'
import { MARK_GLYPH, MARK_WORD, phaseGroups, stepRows, type StepRow } from './planPhases'
import { useControl } from './useControl'
import './step-story.css'

/** One step. Its row opens (closed on first paint) onto the agents of its run and what they did: nothing is read until it is opened. */
function Step({
  row,
  snapshot,
  byId,
  asking,
  anyBusy,
  stopping,
  onStop,
  onPick,
  picked,
}: {
  row: StepRow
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
  const n = row.node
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
        <span className="pw-mark" data-mark={row.mark} role="img" aria-label={MARK_WORD[row.mark]}>
          {MARK_GLYPH[row.mark]}
        </span>
        <span className="pw-id">{row.id}</span>
        <b className="pw-step-name" title={nodeName(n)}>
          {nodeName(n)}
        </b>
        {row.checking && (
          <span className="pw-audit" data-kind="checking">
            Audit · checking
          </span>
        )}
        {row.sentBack > 0 && (
          <span className="pw-audit" data-kind="back">
            {row.sentBack > 1 ? `Sent back ${row.sentBack} times` : 'Sent back'}
          </span>
        )}
        {row.verdict && <span className="pw-audit">{row.verdict}</span>}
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
          <StepAgents taskId={n.task_id} stamp={n.state} onPick={onPick} selectedSession={picked}>
            {(run) => <StepStory run={run} onPick={onPick} />}
          </StepAgents>
        </div>
      </Fold>
    </li>
  )
}

/** The per-step detail list (project_view.js `stepsHtml`): the plan's steps in phases, each with its id (W-1, W-2, ...), a mark, its plain-word state, its
 *  attempt, what Audit's rows say of it (checking now, sent back, its opinion), what it used (calls / minutes / about $), what it starts after, which steps
 *  it shares files with, the files it may change, why it did not finish, and a Stop button while it runs. A step opens onto its agents and their story. */
export function StepList({
  snapshot,
  audit = [],
  reload,
}: {
  snapshot: ProjectSnapshot
  /** the project's audit rows (GET /api/projects/{id}/audit): what Audit sent back and what the reviewer said */
  audit?: readonly AuditRow[]
  reload: () => void
}): ReactElement | null {
  const { busy, error, run } = useControl(reload)
  const [opened, setOpened] = useState<TeamAgent | null>(null)
  const rows = stepRows(snapshot, audit)
  if (rows.length === 0) return null

  const byId = new Map(rows.map((r) => [r.node.id, r.node] as [string, ProjectNode]))
  const asking: Record<string, boolean> = {}
  for (const q of snapshot.questions ?? []) asking[q.node_id] = true
  const groups = phaseGroups(rows)
  const dept = deptOf(snapshot) ?? ''

  return (
    <section className="pw-steps-sec" aria-labelledby="pw-steps-h">
      <h2 id="pw-steps-h">Each step</h2>
      {error && (
        <p className="pw-err" role="alert">
          {error}
        </p>
      )}
      {groups.map((g) => (
        <div key={g.key} className="pw-phase-group">
          <h3 className="pw-phase">{g.label}</h3>
          <ul className="pw-steps">
            {g.rows.map((r) => (
              <Step
                key={r.node.id}
                row={r}
                snapshot={snapshot}
                byId={byId}
                asking={asking[r.node.id] === true}
                anyBusy={busy !== null}
                stopping={busy === r.node.id}
                onStop={() => run(r.node.id, () => stopNode(r.node.id))}
                onPick={setOpened}
                picked={opened?.session_id}
              />
            ))}
          </ul>
        </div>
      ))}
      {opened && <AgentRecord agent={opened} dept={dept} run={dept ? (opened.run_id ?? '') : ''} onClose={() => setOpened(null)} />}
    </section>
  )
}
