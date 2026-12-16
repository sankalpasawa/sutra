import { useCallback, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { continuableTask } from '../api/teamActions'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { DepartmentWire } from '../api/orgTeams'
import { isPersonKey } from '../api/teamRun'
import type { ChatRow, TeamState } from '../api/teamRun'
import { ArchivedBanner } from '../components/ArchivedBanner'
import { TeamAgents } from '../components/session/TeamAgents'
import { useArchivedBanner } from '../hooks/useArchivedBanner'
import { useTeamList } from '../hooks/useTeamList'
import { useArtifacts, useTeamDept, useTeamRun } from '../hooks/useTeamRun'
import { agentOrgRoute, teamRoute } from '../lib/routes'
import type { TeamTab } from '../lib/routes'
import { AgentPanel } from './team/AgentPanel'
import type { DraftSeed } from '../components/chat/Composer'
import { AshaChat } from './team/AshaChat'
import { CenterTabs, resolveTab } from './team/CenterTabs'
import { CrewRail } from './team/CrewRail'
import { MadeTab } from './team/MadeTab'
import { WorkGraph } from './team/WorkGraph'
import { PagePreview, pageOf } from './team/PagePreview'
import { PartDrawer } from './team/PartDrawer'
import type { DrawerSubject } from './team/PartDrawer'
import { PlanRail } from './team/PlanRail'
import { TeamBanner } from './team/TeamBanner'
import { TeamEmpty } from './team/TeamEmpty'
import { TeamHeader } from './team/TeamHeader'
import { crew } from './team/crew'
import { progressOf } from './team/journey'
import { addressText, ashaProgress, chatPlaceholder, isAsking, isRunning, settledCount, titleOf } from './team/phase'
import { useCrumb } from './team/crumb'
import { useTeamAsks } from './team/useTeamAsks'
import '../styles/team.css'
import '../styles/team-chat.css'

/** The native team page, `/team/:deptId`: where a project's team is in its run, who is doing what, the plan, and how the output was
 *  made. It reads the engine's own routes (see api/teamRun.ts) and lives in the app's shell and theme; it never opens the old page.
 *  `?run=<j2-...>` shows a saved run, `?tab=` the centre tab, `?chat=1` opens Asha's chat in the right-hand panel and `?agent=<who>` an agent's Claude
 *  session there. `?agent=all` is the Agent view: a page of cards, the width of the team page, in place of the rail, the centre and the panel (D579). */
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
  const tabParam = params.get('tab')
  const archived = useArchivedBanner()
  const { read, reload } = useTeamRun(deptId, run)
  const name = dept.name || deptId
  const side = sideOf(params)
  const setQuery = (changes: Record<string, string | null>): void =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(changes)) {
          if (v === null) next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: true },
    )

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
      tabParam={tabParam}
      dept={dept}
      side={side}
      onTab={(t) => setQuery({ tab: t })}
      onSide={(next) => setQuery({ chat: next.chat ? '1' : null, agent: next.agent ?? null })}
      onReload={reload}
    />
  )
}

/** What the page opens, as the URL holds it: Asha's chat (`?chat=1`) or one agent's session (`?agent=<person | function | step>`) in the right-hand panel,
 *  or the Agent view (`?agent=all`) as a page of its own. The chat wins when both are present. */
export type Side = { chat: boolean; agent: string | null }
export const AGENT_ALL = 'all'
function sideOf(params: URLSearchParams): Side {
  const agent = params.get('agent')
  return { chat: params.get('chat') === '1', agent: agent && /^[A-Za-z0-9_.-]{1,40}$/.test(agent) ? agent : null }
}

function TeamRunView({
  deptId,
  run,
  state,
  chat,
  archived,
  tabParam,
  dept,
  side,
  onTab,
  onSide,
  onReload,
}: {
  deptId: string
  run: string | undefined
  state: TeamState
  chat: ChatRow[]
  archived: { archived: boolean; note: string }
  /** The `?tab=` value as the address holds it; the tab it names depends on whether the team builds a page. */
  tabParam: string | null
  dept: DepartmentWire
  side: Side
  onTab: (t: TeamTab) => void
  onSide: (next: Side) => void
  onReload: () => void
}): ReactElement {
  const [drawer, setDrawer] = useState<DrawerSubject | null>(null)
  const artifacts = useArtifacts(deptId, run, `${state.total}|${state.status}|${state.versions}`)
  const asks = useTeamAsks(deptId)
  const { teams } = useTeamList()
  const row = teams.find((t) => t.id === deptId) ?? null
  const title = titleOf(state, chat)
  const crumb = useCrumb(deptId, title)
  const [planOpen, setPlanOpen] = useState(false)
  const lines = useMemo(() => crew(state, chat, asks.items), [state, chat, asks.items])
  // a team that builds a page has a Page tab: the run says it (`page`), or the run's own list holds a page
  const hasPage = state.page !== '' || pageOf(artifacts.list) !== null
  const tab = resolveTab(tabParam, hasPage)
  // "Ask for a change" on the Page tab opens Asha's chat with the sentence started (a new object each time: one ask, one fill)
  const [seed, setSeed] = useState<DraftSeed | null>(null)
  const askChange = useCallback(
    (text: string) => {
      setSeed({ text })
      onSide({ chat: true, agent: null })
    },
    [onSide],
  )
  const closeDrawer = useCallback(() => setDrawer(null), [])
  const openPart = useCallback((sec: string) => setDrawer({ kind: 'part', sec }), [])
  const openArt = useCallback(
    (name: string) => {
      const d = artifacts.list?.deliverables.find((x) => x.name === name)
      if (d) setDrawer({ kind: 'art', name: d.name, label: d.label, file: d.file })
    },
    [artifacts.list],
  )

  const openChat = side.chat
  const openAgents = !openChat && side.agent === AGENT_ALL
  const openAgent = !openChat && side.agent !== null && side.agent !== AGENT_ALL ? side.agent : null
  const hasSide = openChat || openAgent !== null
  const closeSide = useCallback(() => onSide({ chat: false, agent: null }), [onSide])
  const openedPerson = openAgent && isPersonKey(openAgent) ? openAgent : null

  return (
    <div className="team">
      <ArchivedBanner archived={archived.archived} note={archived.note} />
      <TeamHeader
        deptId={deptId}
        run={run}
        title={title}
        row={row}
        crumb={crumb}
        progress={progressOf(state)}
        state={state}
        chat={chat}
        asks={asks.items}
        fileCount={(artifacts.list?.deliverables.length ?? 0) + (artifacts.list?.records ?? 0)}
        archived={archived.archived}
        liveTaskId={typeof dept.live_task_id === 'string' ? dept.live_task_id : null}
        continueTaskId={continuableTask(dept)}
        chatOpen={openChat}
        agentsOpen={openAgents}
        onChat={() => (openChat ? closeSide() : onSide({ chat: true, agent: null }))}
        onAgents={() => (openAgents ? closeSide() : onSide({ chat: false, agent: AGENT_ALL }))}
        onReset={onReload}
      />
      {openAgents ? (
        <div className="team-body is-page">
          <TeamAgents deptId={deptId} runId={run} onClose={closeSide} />
        </div>
      ) : (
        <div className={`team-body${hasSide ? ' has-side' : ''}`}>
          <aside className="team-rail" aria-label="Your team and the plan">
            <CrewRail
              lines={lines}
              open={openedPerson}
              onOpen={(who) => onSide({ chat: false, agent: openedPerson === who ? null : who })}
              plan={{ done: settledCount(state), total: state.partsTotal, open: planOpen, onToggle: () => setPlanOpen((o) => !o) }}
              chat={{ open: openChat, ask: lines.asha.ask, onToggle: () => (openChat ? closeSide() : onSide({ chat: true, agent: null })) }}
            />
            <PlanRail state={state} phoneOpen={planOpen} onOpenPart={openPart} />
          </aside>
          <section className="team-main" aria-label="The work">
            <TeamBanner state={state} chat={chat} asks={asks.items} onAnswer={() => onSide({ chat: true, agent: null })} />
            <CenterTabs
              tab={tab}
              onTab={onTab}
              live={isRunning(state)}
              address={addressText(state)}
              page={
                hasPage ? (
                  <PagePreview
                    dept={deptId}
                    run={run}
                    parts={state.parts}
                    list={artifacts.list}
                    live={isRunning(state)}
                    waiting={isRunning(state) || isAsking(state, chat, asks.items)}
                    onAsk={askChange}
                    onOpenPart={openPart}
                  />
                ) : null
              }
            >
              <MadeTab dept={deptId} run={run} state={state} chat={chat} asks={asks.items} artifacts={artifacts} onOpenPart={openPart} onOpenArt={openArt} />
              <WorkGraph dept={deptId} run={run} live={isRunning(state)} />
            </CenterTabs>
          </section>
          {hasSide && (
            <aside
              className="team-side"
              aria-label={openChat ? 'Chat with Asha' : 'An agent’s session'}
              onKeyDown={(e) => {
                if (e.key === 'Escape') closeSide()
              }}
            >
              {openChat ? (
                <AshaChat
                  deptId={deptId}
                  asks={asks}
                  state={state}
                  chat={chat}
                  sessionId={typeof dept.session_id === 'string' && dept.session_id ? dept.session_id : null}
                  archived={archived.archived}
                  progress={ashaProgress(state, chat, asks.items)}
                  placeholder={chatPlaceholder(state, chat, asks.items)}
                  seed={seed}
                  onClose={closeSide}
                />
              ) : (
                openAgent && (
                  <AgentPanel
                    key={openAgent}
                    deptId={deptId}
                    runId={run}
                    param={openAgent}
                    state={state}
                    line={openedPerson ? lines[openedPerson] : null}
                    onMessage={() => onSide({ chat: true, agent: null })}
                    onClose={closeSide}
                  />
                )
              )}
            </aside>
          )}
        </div>
      )}
      {drawer && <PartDrawer dept={deptId} run={run} subject={drawer} state={state} onClose={closeDrawer} onOpenPart={openPart} />}
    </div>
  )
}
