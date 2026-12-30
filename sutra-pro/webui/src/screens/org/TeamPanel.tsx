import { useState } from 'react'
import type { ReactElement } from 'react'
import { fetchTeamCosts } from '../../api/org'
import { fetchProjectSnapshot } from '../../api/project'
import { fetchRunMap } from '../../api/runMap'
import { fetchArtifacts, fetchTeamState } from '../../api/teamRun'
import type { TeamState } from '../../api/teamRun'
import type { AgentKey } from '../../api/types'
import { LinkButton } from '../../components/ui/Button'
import { Face } from '../../components/ui/Face'
import type { FaceState } from '../../components/ui/Face'
import { KeyValue, ListRow } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { SidePanel } from '../../components/ui/Page'
import { JOB, JOBS } from '../../lib/faces'
import { money, moneyLimit } from '../../lib/money'
import { projectRoute, teamRoute } from '../../lib/routes'
import { day } from '../../lib/when'
import { NotRead, Part } from '../team/side/parts'
import { useRead } from '../team/side/useRead'
import { several } from '../team/side/words'
import { Link } from 'react-router-dom'
import { Purpose } from './Purpose'
import { RenameTeam } from './RenameTeam'
import { TeamMenu } from './TeamMenu'
import { TeamRules } from './TeamRules'
import { isAtWork, lastUsed } from './teams'
import type { OrgTeam } from './teams'
import { neighbours } from './neighbours'

export type Editing = 'name' | 'purpose' | null

export interface TeamPanelProps {
  team: OrgTeam
  /** All teams, to name the ones it works with. */
  teams: readonly OrgTeam[]
  parts: readonly string[]
  /** The panel opens with the box for the purpose. */
  editing: Editing
  onEdit: (what: Editing) => void
  onAgent: (job: AgentKey) => void
  onTeam: (id: string) => void
  onChanged: () => void
  onClose: () => void
}

/** What each of the five does in this team now; the numbers are the run's own. */
function doing(job: AgentKey, run: TeamState | null, checks: number | null, asks: boolean): string {
  const busy = run?.live.filter((l) => /^W-/.test(l.key)).length ?? 0, planned = run?.partsTotal ?? 0
  switch (job) {
    case 'identity':
      return asks ? 'waits for your answer' : 'talks to you'
    case 'adaptation':
      return planned ? `planned ${several(planned, 'workflow')}` : 'plans the work'
    case 'priority':
      return run?.usd ? `${money(run.usd.used)}${run.usd.limit ? ` of ${moneyLimit(run.usd.limit)}` : ' so far'}` : 'keeps the budget'
    case 'coordination':
      return busy ? `keeps ${busy} busy` : 'hands out the work'
    case 'audit':
      return checks ? `${several(checks, 'check')} so far` : 'checks the work'
  }
}

/** One team beside the circles or the list: what it is for, who is in it, its rules, whom it works with, and what it did and cost. */
export function TeamPanel({ team, teams, parts, editing, onEdit, onAgent, onTeam, onChanged, onClose }: TeamPanelProps): ReactElement {
  const stamp = `${team.state}|${team.word}|${team.standing?.lastAt ?? ''}`, project = team.standing?.project ?? null
  const state = useRead(() => fetchTeamState(team.id, 0), stamp)
  const map = useRead(() => fetchRunMap(team.id), stamp)
  const made = useRead(() => fetchArtifacts(team.id), stamp)
  const costs = useRead(() => fetchTeamCosts('all'), stamp)
  const plan = useRead(() => (project ? fetchProjectSnapshot(project.id) : Promise.resolve(null)), project?.id ?? '')
  const [renamed, setRenamed] = useState(''), [refused, setRefused] = useState('')
  const run = state.read.status === 'ready' ? (state.read.data.state ?? null) : null
  const checks = map.read.status === 'ready' ? (map.read.data?.checks.run ?? null) : null
  const files = made.read.status === 'ready' ? made.read.data.deliverables.length : 0
  const spent = costs.read.status === 'ready' ? (costs.read.data.get(team.id) ?? 0) : null
  const builders = run?.live.filter((l) => /^W-/.test(l.key)).length ?? 0
  // the Orchestrator is at work as long as it keeps builders busy
  const standing = (job: AgentKey): FaceState => (run?.live.some((l) => l.key === job) || (job === 'coordination' && builders > 0) ? 'work' : job === 'identity' && team.state === 'ask' ? 'wait' : 'idle')
  const beside = plan.read.status === 'ready' && plan.read.data ? neighbours(plan.read.data, team.id).flatMap((n) => teams.filter((t) => t.id === n.id).map((t) => ({ team: t, sub: n.sub }))) : []
  const name = renamed || team.name, used = lastUsed(team), runs = team.standing?.runs ?? 0

  return (
    <SidePanel
      label={name}
      sign={<Mark state={team.state} size={18} />}
      title={editing === 'name' ? <RenameTeam id={team.id} name={name} refused={refused !== ''} onRefused={setRefused} onDone={(next) => (setRenamed(next), onEdit(null), onChanged())} /> : name}
      actions={<TeamMenu team={team} onEdit={onEdit} />}
      onClose={onClose}
    >
      {editing === 'name' && refused && <p id="org-rename-says" role="alert" className="k-t13 k-bad k-wrap">{refused} It is still called “{name}”.</p>}
      <Purpose key={team.id} team={team} open={editing === 'purpose'} onOpen={(open) => onEdit(open ? 'purpose' : null)} onKept={onChanged} />
      <div className="k-row org-acts">
        <LinkButton look="primary" to={teamRoute(team.id)}>
          Open it
        </LinkButton>
        <LinkButton icon="msg" to={teamRoute(team.id, { side: 'chat' })}>
          Talk to it
        </LinkButton>
      </div>

      <Part title="Now">
        <p className={`k-t14 ${team.state === 'ask' || team.open ? 'k-ask' : team.state === 'bad' ? 'k-bad' : 'k-f2'}`}>{nowOf(team, run)}</p>
        {team.archived && <p className="k-t13 k-m">It is in the archive.</p>}
        {state.read.status === 'failed' && <NotRead what="What it does now" onRetry={state.again} />}
      </Part>

      <Part title="Who is in it">
        <ul className="org-who">
          {JOBS.map((job) => (
            <li key={job}>
              <button type="button" onClick={() => onAgent(job)} data-state={standing(job)}>
                <Face kind={job} size={22} state={standing(job)} />
                <b>{JOB[job]}</b>
                <span className="k-ell">{doing(job, run, checks, team.state === 'ask')}</span>
              </button>
            </li>
          ))}
          {builders > 0 && (
            <li>
              <Link to={teamRoute(team.id, { tab: 'map' })}>
                <Face kind="builder" size={22} state="work" />
                <b>{several(builders, 'builder')}</b>
                <span className="k-ell">at work</span>
              </Link>
            </li>
          )}
        </ul>
        {parts.length > 0 && <p className="k-t13 k-m k-wrap">Its parts: {parts.join(', ')}</p>}
      </Part>

      <TeamRules key={`rules ${team.id}`} deptId={team.id} />

      {beside.length > 0 && (
        <Part title="Works with">
          <div className="org-beside">
            {beside.map((b) => (
              <ListRow key={b.team.id} sign={<Mark state={b.team.state} />} head={b.team.name} sub={b.sub} onOpen={() => onTeam(b.team.id)} />
            ))}
          </div>
        </Part>
      )}

      <Part title="Since it began">
        <KeyValue
          width={84}
          rows={[
            team.standing !== null && ['Runs', runs === 0 ? 'none yet' : `${runs}${team.standing.firstAt ? `, since ${day(team.standing.firstAt)}` : ''}`],
            files > 0 && ['Results', <Link key="f" className="k-lk blue" to={teamRoute(team.id, { tab: 'files' })}>{several(files, 'file')}</Link>],
            spent !== null && ['Cost', spent > 0 ? `${money(spent)} in all` : 'nothing yet'],
            used !== '' && ['Last used', used],
            project !== null && ['Project', <Link key="p" className="k-lk blue" to={projectRoute(project.id)} title="Open the project">{project.name}</Link>],
          ]}
        />
      </Part>
    </SidePanel>
  )
}

/** What the team does at this moment, in one sentence. */
function nowOf(team: OrgTeam, run: TeamState | null): string {
  const live = run?.live[0]
  if (isAtWork(team)) {
    const built = team.standing?.total ? `${team.standing.done} of ${team.standing.total} workflows are built.` : 'It is at work.'
    if (team.state === 'wait') return `${built} Nothing has moved for a while.`
    return live?.tool ? `${built} ${live.tool}.`.replace(/\.\.$/, '.') : built
  }
  if (team.state === 'ask') return 'It waits for your answer.'
  if (team.open) return 'Its last work is done, with something left open.'
  if (team.state === 'done') return team.says === 'ready' ? 'Its last work is ready.' : 'Its last work is ready, but not all of its checks passed.'
  if (team.state === 'bad') return 'Its last run did not finish.'
  if (team.state === 'stop') return 'Its last run was stopped. It can go on from there.'
  return team.word === 'waits' ? 'It waits until other work has ended.' : 'It has not started yet.'
}
