import type { ReactElement } from 'react'
import type { TeamState } from '../../api/teamRun'
import { TeamAvatar } from './TeamAvatar'
import { PERSONAS } from './persona'
import { partNote, partsBuilt, planGroups, settledCount } from './phase'
import { doneFlag } from './settled'
import type { DoneFlag } from './settled'
import { partPhases } from './partPhases'

const MARK: Record<string, string> = { done: '✓', ask: '?', bad: '!' }
/** What the rail marks a built part that is not a clean finish with: a tick says finished, so none of these is one (D614). */
const FLAG_MARK: Record<DoneFlag, string> = { checks_failed: '!', awaiting_real_run: '…', unsettled: '…' }

/** THE PLAN: one row per part, grouped by document when the run makes design documents, each with who makes it. A row opens the
 *  part's record. Below 820px it is shut until the dock's Plan button opens it (`phoneOpen`). */
export function PlanRail({ state, phoneOpen, onOpenPart }: { state: TeamState; phoneOpen: boolean; onOpenPart: (sec: string) => void }): ReactElement {
  const groups = planGroups(state)
  const phases = partPhases(groups)
  return (
    <section id="team-plan" className={`team-plan${phoneOpen ? ' phone-open' : ''}`} aria-labelledby="team-plan-h">
      <h2 id="team-plan-h" className="team-kicker">
        The plan
        {state.partsTotal > 0 && (
          <span className="team-count" title={partsBuilt(state)} aria-label={partsBuilt(state)}>
            {`${settledCount(state)}/${state.partsTotal}`}
          </span>
        )}
      </h2>
      {groups.length === 0 ? (
        <p className="team-none">{state.status === 'running' ? 'The plan appears here as the team writes it.' : 'No parts yet.'}</p>
      ) : (
        <ol className="team-plan-list">
          {phases.map((ph) => (
            <li key={ph.key} className="team-plan-phase">
              {ph.label && <h3 className="team-phase">{ph.label}</h3>}
              <ol>
                {ph.groups.map((g) => (
                  <li key={g.key ?? 'all'} className="team-plan-group">
                    {g.key && ph.key !== 'page' && <h4 className="team-group">{g.label}</h4>}
                    <ul>
                      {g.parts.map((p) => {
                        const note = partNote(p)
                        const flag = doneFlag(p)
                        return (
                          <li key={p.sec}>
                            <button type="button" className={`team-step ${p.st}`} data-flag={flag ?? undefined} data-who={p.person} title={PERSONAS[p.person].name} onClick={() => onOpenPart(p.sec)}>
                              <span className="team-step-ic" aria-hidden="true">
                                {flag ? FLAG_MARK[flag] : (MARK[p.st] ?? '')}
                              </span>
                              <span className="team-step-name">
                                <span className="trunc">{p.name}</span>
                                {note && <small className="trunc">{note}</small>}
                              </span>
                              <TeamAvatar who={p.person} size={22} />
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
