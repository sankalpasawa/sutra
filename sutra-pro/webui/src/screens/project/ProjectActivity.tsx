import type { ReactElement } from 'react'
import { decidedList } from '../../api/project'
import { fetchDecisions } from '../../api/runPanels'
import type { Decision } from '../../api/runPanels'
import { Icon } from '../../components/ui/Icon'
import { SidePanel } from '../../components/ui/Page'
import { Seg } from '../../components/ui/controls'
import { clock } from '../../lib/when'
import { RunContext } from '../team/RunContext'
import { Decisions, Everything } from '../team/side/ActivityPanel'
import { Coming, Did, NotRead, Part } from '../team/side/parts'
import { useRead } from '../../hooks/useRead'
import { stampOf } from '../team/side/words'
import { OfTeam, useProject } from './ProjectContext'
import { answeredWords } from '../../lib/projectText'
import { listed } from '../../lib/words'

/** Everything that happened in the project, all teams together, or only what was decided without asking you: by a team, or by Sutra Pro on a question
 *  of the project while "Decide for me" was on. */
export function ProjectActivity({ onClose }: { onClose: () => void }): ReactElement {
  const { audit, names, steps, runOf, snapshot, whole } = useProject(), { view, go } = whole
  const runs = steps.flatMap((n) => runOf(n.id) ? [{ step: n.id, run: runOf(n.id)! }] : [])
  const { read, again } = useRead(
    () => Promise.all(runs.map(async ({ step, run }): Promise<{ step: string; rows: Decision[] | null }> => ({ step, rows: await fetchDecisions(run.deptId, run.run).then((all) => [...all].reverse(), () => null) }))),
    runs.map(({ step, run }) => `${step}${stampOf(run.state)}`).join(),
  )
  const answered = decidedList(audit).reverse()
  const got = read.status === 'ready' ? read.data : []
  const byTeam = got.flatMap(({ step, rows }) => (rows?.length ? [{ step, rows }] : [])), lost = got.filter((t) => t.rows === null).map((t) => names.get(t.step) ?? '')
  const n = answered.length + byTeam.reduce((sum, t) => sum + t.rows.length, 0)
  return (
    <SidePanel label="All activity" sign={<Icon name="pulse" size={16} />} title="All activity" onClose={onClose}>
      <div>
        <Seg
          small
          label="What to show"
          value={view.side === 'decisions' ? 'decisions' : 'activity'}
          options={[
            { value: 'activity', label: 'Everything' },
            { value: 'decisions', label: n > 0 ? `Decisions ${n}` : 'Decisions' },
          ]}
          onChange={(side: 'activity' | 'decisions') => go({ side, of: '' })}
        />
      </div>
      {view.side !== 'decisions' ? (
        <RunContext.Provider value={whole}>
          <Everything />
        </RunContext.Provider>
      ) : (
        <>
          {answered.length > 0 && (
            <Part title="Answered for you">
              <p className="k-t13 k-m">Decide for me was on. It never raises a budget, and never answers a question about your computer.</p>
              <ul>
                {answered.map((d) => (
                  <Did key={d.seq} at={clock(Date.parse(d.at) / 1000)} icon={d.decision === 'yes' ? 'check' : 'x'} note={names.get(d.node_id)}>
                    {answeredWords(d, names.get(d.node_id), snapshot.project)}
                  </Did>
                ))}
              </ul>
            </Part>
          )}
          {lost.length > 0 && <NotRead what={`The decisions of ${listed(lost)}`} onRetry={again} />}
          {read.status === 'loading' && runs.length > 0 ? (
            <Coming label="Loading the decisions" />
          ) : byTeam.length === 0 ? (
            answered.length === 0 && lost.length === 0 && <p className="k-t13 k-m">Nothing was decided without you. What a team is not sure of, it asks you.</p>
          ) : (
            byTeam.map(({ step, rows }) => (
              <Part key={step} title={names.get(step) ?? ''}>
                <OfTeam step={step}>
                  <Decisions rows={rows} onAsk={(text) => whole.ask(text)} />
                </OfTeam>
              </Part>
            ))
          )}
        </>
      )}
    </SidePanel>
  )
}
