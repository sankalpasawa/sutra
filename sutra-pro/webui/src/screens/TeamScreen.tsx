import { useCallback, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { DepartmentWire } from '../api/orgTeams'
import type { ChatRow, TeamState } from '../api/teamRun'
import { ArchivedBanner } from '../components/ArchivedBanner'
import { useArchivedBanner } from '../hooks/useArchivedBanner'
import { useArtifacts, useTeamDept, useTeamRun } from '../hooks/useTeamRun'
import { agentOrgRoute, teamRoute } from '../lib/routes'
import type { TeamTab } from '../lib/routes'
import { CenterTabs, resolveTab } from './team/CenterTabs'
import { CrewRail } from './team/CrewRail'
import { MadeTab } from './team/MadeTab'
import { PartDrawer } from './team/PartDrawer'
import type { DrawerSubject } from './team/PartDrawer'
import { PlanRail } from './team/PlanRail'
import { TeamEmpty } from './team/TeamEmpty'
import { TeamHeader } from './team/TeamHeader'
import { crew } from './team/crew'
import { progressOf } from './team/journey'
import { isRunning, phase, statusTone, titleOf } from './team/phase'
import '../styles/team.css'

/** The native team page, `/team/:deptId`: where a project's team is in its run, who is doing what, the plan, and how the output was
 *  made. It reads the engine's own routes (see api/teamRun.ts) and lives in the app's shell and theme; it never opens the old page.
 *  `?run=<j2-...>` shows a saved run, `?tab=` the centre tab. */
export function TeamScreen(): ReactElement {
  const { deptId } = useParams()
  const { read, reload } = useTeamDept(deptId)

  if (read.status === 'loading') {
    return (
      <div className="team team-state" role="status" aria-live="polite">
        <p className="team-none">Loading the team…</p>
      </div>
    )
  }
  if (read.status === 'missing') {
    return (
      <div className="team team-state" role="alert">
        <h1 className="bric">{`No team called ${deptId ?? ''}`.trim()}</h1>
        <p className="team-none">It may have been deleted, or the link is out of date.</p>
        <Link className="btn ghost" to={agentOrgRoute()}>
          See all teams
        </Link>
      </div>
    )
  }
  if (read.status === 'error') {
    return (
      <div className="team team-state" role="alert">
        <h1 className="bric">This team could not be read</h1>
        <p className="team-none">{read.message}</p>
        <button type="button" className="btn" onClick={reload}>
          Try again
        </button>
      </div>
    )
  }
  return <TeamPage key={deptId} deptId={deptId as string} dept={read.dept} />
}

function TeamPage({ deptId, dept }: { deptId: string; dept: DepartmentWire }): ReactElement {
  const [params, setParams] = useSearchParams()
  const run = params.get('run') || undefined
  const tab = resolveTab(params.get('tab'))
  const archived = useArchivedBanner()
  const { read, reload } = useTeamRun(deptId, run)
  const name = dept.name || deptId

  if (read.status === 'loading') {
    return (
      <div className="team team-state" role="status" aria-live="polite">
        <p className="team-none">Loading the team…</p>
      </div>
    )
  }
  if (read.status === 'error') {
    return (
      <div className="team team-state" role="alert">
        <h1 className="bric">This team could not be read</h1>
        <p className="team-none">{read.message}</p>
        <button type="button" className="btn" onClick={reload}>
          Try again
        </button>
      </div>
    )
  }
  if (read.status === 'empty') {
    return run ? (
      <div className="team team-state" role="alert">
        <h1 className="bric">That saved run could not be found</h1>
        <p className="team-none">It may have been removed.</p>
        <Link className="btn ghost" to={teamRoute(deptId)}>
          Back to {name}
        </Link>
      </div>
    ) : (
      <div className="team">
        <ArchivedBanner archived={archived.archived} note={archived.note} />
        <TeamEmpty dept={deptId} name={name} archived={archived.archived} onSent={reload} />
      </div>
    )
  }
  const started = read.chat.length > 0 || !!read.state.saved
  if (!started) {
    return (
      <div className="team">
        <ArchivedBanner archived={archived.archived} note={archived.note} />
        <TeamEmpty dept={deptId} name={name} archived={archived.archived} onSent={reload} />
      </div>
    )
  }
  return (
    <TeamRunView
      deptId={deptId}
      run={run}
      state={read.state}
      chat={read.chat}
      archived={archived}
      tab={tab}
      onTab={(t) =>
        setParams(
          (prev) => {
            const next = new URLSearchParams(prev)
            next.set('tab', t)
            return next
          },
          { replace: true },
        )
      }
    />
  )
}

function TeamRunView({
  deptId,
  run,
  state,
  chat,
  archived,
  tab,
  onTab,
}: {
  deptId: string
  run: string | undefined
  state: TeamState
  chat: ChatRow[]
  archived: { archived: boolean; note: string }
  tab: TeamTab
  onTab: (t: TeamTab) => void
}): ReactElement {
  const [drawer, setDrawer] = useState<DrawerSubject | null>(null)
  const artifacts = useArtifacts(deptId, run, `${state.total}|${state.status}|${state.versions}`)
  const lines = useMemo(() => crew(state, chat), [state, chat])
  const closeDrawer = useCallback(() => setDrawer(null), [])
  const openPart = useCallback((sec: string) => setDrawer({ kind: 'part', sec }), [])
  const openArt = useCallback(
    (name: string) => {
      const d = artifacts.list?.deliverables.find((x) => x.name === name)
      if (d) setDrawer({ kind: 'art', name: d.name, label: d.label, file: d.file })
    },
    [artifacts.list],
  )

  return (
    <div className="team">
      <ArchivedBanner archived={archived.archived} note={archived.note} />
      <TeamHeader title={titleOf(state, chat)} phase={phase(state, chat)} tone={statusTone(state, chat)} progress={progressOf(state)} />
      <div className="team-body">
        <aside className="team-rail" aria-label="Your team and the plan">
          <CrewRail lines={lines} />
          <PlanRail state={state} onOpenPart={openPart} />
        </aside>
        <section className="team-main" aria-label="The work">
          <CenterTabs tab={tab} onTab={onTab} live={isRunning(state)}>
            <MadeTab dept={deptId} run={run} state={state} chat={chat} artifacts={artifacts} onOpenPart={openPart} onOpenArt={openArt} />
          </CenterTabs>
        </section>
      </div>
      {drawer && <PartDrawer dept={deptId} run={run} subject={drawer} state={state} onClose={closeDrawer} onOpenPart={openPart} />}
    </div>
  )
}
