import { useEffect, useLayoutEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { fetchNodeChatSessions } from '../api/chat'
import { deptsOf } from '../api/project'
import { useProjectDetail, type ProjectData } from '../hooks/useProjectDetail'
import { DUR, EASE_OUT, pageTransition } from '../motion/transitions'
import { ProjectHeader } from './project/ProjectHeader'
import { WorkView } from './project/WorkView'
import { ResultView } from './project/ResultView'
import { GeneralView } from './project/GeneralView'
import { AuditTimeline } from './project/AuditTimeline'
import { HandoffLog } from './project/HandoffLog'
import { ChatPanel } from './project/ChatPanel'
import { AgentViewPanel } from './project/AgentViewPanel'
import { PageTab } from './project/PageTab'
import { FINAL } from './project/projectText'
import { liveTeams } from './project/quiet'
import { QuietContext, useProjectQuiet } from './project/useProjectQuiet'
import { usePlanPages } from './project/usePlanPages'
import { projectParams } from '../lib/routes'
import type { ProjectTab } from '../lib/routes'
import { ArchivedBanner } from '../components/ArchivedBanner'
import { useArchivedBanner } from '../hooks/useArchivedBanner'
import './project/project-work.css'

/** The tabs of the page, in order; the address's `?tab=` names one by its key. The Page tab is there only when a team of the plan has made a page. */
const TABS: ReadonlyArray<{ key: ProjectTab; label: string }> = [
  { key: 'work', label: 'The work' },
  { key: 'page', label: 'Page' },
  { key: 'result', label: 'Result' },
  { key: 'files', label: 'Files' },
  { key: 'how', label: 'How it was made' },
]

/** The tab a `?tab=` value names: one of the tabs (`?tab=page` on a plan that made no page is no tab at all), else The work. */
export function resolveProjectTab(param: string | null, hasPage: boolean): ProjectTab {
  const found = TABS.find((t) => t.key === param)
  return found && (found.key !== 'page' || hasPage) ? found.key : 'work'
}

/** Project — the multi-agent project page (MAN-13, D326). It reads the live snapshot, audit and
 *  hand-off log (GET /api/projects/{id} + /audit + /messages) and refetches them, coalesced, on the
 *  SSE project/node/task events; a project that does not exist says so, never a sample. */
export function ProjectScreen(): ReactElement {
  const { id } = useParams()
  const { state, reload } = useProjectDetail(id)

  if (state.status === 'loading') {
    return (
      <div className="proj proj-state" role="status" aria-live="polite">
        <p className="proj-state-text">Loading the project…</p>
      </div>
    )
  }
  if (state.status === 'missing' || state.status === 'error') {
    return (
      <div className="proj proj-state" role="alert">
        <h1 className="bric">{state.status === 'missing' ? 'No such project' : 'This project could not load'}</h1>
        <p className="proj-state-text">
          {state.status === 'missing' ? 'It may have been removed, or the link is out of date.' : state.message}
        </p>
        <Link className="btn ghost" to="/">
          Back to start
        </Link>
      </div>
    )
  }
  return <ProjectView key={state.data.snapshot.project.id} data={state.data} reload={reload} />
}

/** The chat is open with the page where it is a column beside the work (the one default-open layout column, no-default-open.guard.test.ts); under 981px (livechat.css) it is a
 *  drawer over the work, so it is closed before the first paint there and its header button opens it. */
const isNarrow = (): boolean => typeof window.matchMedia === 'function' && !window.matchMedia('(min-width: 981px)').matches

function ProjectView({
  data,
  reload,
}: {
  data: ProjectData
  reload: () => void
}): ReactElement {
  const { snapshot, audit, messages, detail, filesError } = data
  const [chatOpen, setChatOpen] = useState(true)
  useLayoutEffect(() => {
    if (isNarrow()) setChatOpen(false)
  }, [])
  const [agentViewOpen, setAgentViewOpen] = useState(false)

  // The project's live chat is the team's own chat session, keyed on the dept id (the snapshot
  // carries no session id). Until it resolves the panel shows the handed-in thread; nothing is
  // dropped. (Same resolution the page always did.)
  const [chatSid, setChatSid] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (!detail.deptId) {
      setChatSid(undefined)
      return
    }
    let alive = true
    fetchNodeChatSessions(detail.deptId)
      .then((sessions) => {
        if (!alive) return
        const usable = sessions.filter((s) => s.writable && s.status === 'active')
        const team = usable.find((s) => s.kind === 'department' || s.kind === 'division')
        setChatSid((team ?? usable[0])?.id)
      })
      .catch(() => {
        if (alive) setChatSid(undefined)
      })
    return () => {
      alive = false
    }
  }, [detail.deptId])

  const projectId = snapshot.project.id
  const archived = useArchivedBanner()

  // The tab lives in the address (`?tab=`, and `?team=` on the Page tab), so a link, a reload and Back find it. The Page tab is the page of a team of the plan
  // (the team page's own Page tab): there only when one of them has made a page, so the plan's teams are asked before the tab is drawn.
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab')
  const going = FINAL.indexOf(snapshot.project.status) < 0
  const quiet = useProjectQuiet(liveTeams(snapshot), going)       // D611: the teams' own verdict of "nothing is active", for the words that would say Working
  const pages = usePlanPages(deptsOf(snapshot), (snapshot.nodes ?? []).map((n) => `${n.id}:${n.state}`).join(','), going)
  const pageTeams = pages.status === 'ready' ? pages.teams : []
  const tab = resolveProjectTab(asked, pageTeams.length > 0)
  const looking = asked === 'page' && pages.status === 'loading'
  const tabs = TABS.filter((t) => t.key !== 'page' || pageTeams.length > 0)
  const openTab = (key: ProjectTab): void => setParams(projectParams({ tab: key }), { replace: true })
  const pickTeam = (dept: string): void => setParams(projectParams({ tab: 'page', team: dept }), { replace: true })

  return (
    <QuietContext.Provider value={quiet}>
      <div className="proj">
        <ArchivedBanner archived={archived.archived} note={archived.note} />
        <ProjectHeader
          snapshot={snapshot}
          audit={audit}
          reload={reload}
          chatOpen={chatOpen}
          onToggleChat={() => setChatOpen((o) => !o)}
          onAgentView={() => setAgentViewOpen(true)}
        />
        {agentViewOpen && <AgentViewPanel snapshot={snapshot} onClose={() => setAgentViewOpen(false)} />}

        <div className="tabs" role="tablist" aria-label="Project views">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              className={`tab${tab === t.key ? ' active' : ''}`}
              onClick={() => openTab(t.key)}
            >
              {t.label}
              {tab === t.key && <motion.span layoutId="tab-underline" className="tab-underline" transition={pageTransition} />}
            </button>
          ))}
        </div>

        <div className={`proj-body${chatOpen ? '' : ' chat-closed'}`}>
          <motion.div
            key={`main-${tab}`}
            className="proj-main"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: DUR.fast, ease: EASE_OUT }}
          >
            {looking && (
              <p className="pw-note" role="status">
                Looking for the page…
              </p>
            )}
            {!looking && tab === 'work' && <WorkView projectId={projectId} snapshot={snapshot} audit={audit} reload={reload} />}
            {tab === 'page' && <PageTab teams={pageTeams} team={params.get('team')} onTeam={pickTeam} />}
            {!looking && tab === 'result' && <ResultView snapshot={snapshot} messages={messages} />}
            {!looking && tab === 'files' && <GeneralView detail={detail} snapshot={snapshot} filesError={filesError} />}
            {!looking && tab === 'how' && (
              <div className="pw-history">
                <AuditTimeline audit={audit} project={snapshot.project} />
                <HandoffLog messages={messages} snapshot={snapshot} />
              </div>
            )}
          </motion.div>

          {chatOpen && (
            <ChatPanel
              key="chat"
              thread={detail.chat}
              sid={chatSid}
              deptId={detail.deptId}
              snapshot={snapshot}
              reload={reload}
              onClose={() => setChatOpen(false)}
            />
          )}
        </div>
      </div>
    </QuietContext.Provider>
  )
}
