import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { LIVE } from '../api/config'
import { fetchNodeChatSessions } from '../api/chat'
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
import { ArchivedBanner } from '../components/ArchivedBanner'
import { useArchivedBanner } from '../hooks/useArchivedBanner'
import './project/project-work.css'

const TABS = ['The work', 'Result', 'Files', 'How it was made'] as const
type Tab = (typeof TABS)[number]

/** Project — the multi-agent project page (MAN-13, D326). It reads the live snapshot, audit and
 *  hand-off log (GET /api/projects/{id} + /audit + /messages) and refetches them, coalesced, on the
 *  SSE project/node/task events; a project that does not exist says so, never a sample. */
export function ProjectScreen(): ReactElement {
  const { id } = useParams()
  const { state, live, reload } = useProjectDetail(id)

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
  return <ProjectView key={state.data.snapshot.project.id} data={state.data} live={live} reload={reload} />
}

function ProjectView({
  data,
  live,
  reload,
}: {
  data: ProjectData
  live: 'live' | 'offline'
  reload: () => void
}): ReactElement {
  const { snapshot, audit, messages, detail, filesError } = data
  const [tab, setTab] = useState<Tab>('The work')
  const [chatOpen, setChatOpen] = useState(true)
  const [agentViewOpen, setAgentViewOpen] = useState(false)

  // The project's live chat is the team's own chat session, keyed on the dept id (the snapshot
  // carries no session id). Until it resolves the panel shows the handed-in thread; nothing is
  // dropped. (Same resolution the page always did.)
  const [chatSid, setChatSid] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (!LIVE || !detail.deptId) {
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

  return (
    <div className="proj">
      <ArchivedBanner archived={archived.archived} note={archived.note} />
      <ProjectHeader
        snapshot={snapshot}
        reload={reload}
        live={live}
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((o) => !o)}
        onAgentView={() => setAgentViewOpen(true)}
      />
      {agentViewOpen && <AgentViewPanel snapshot={snapshot} onClose={() => setAgentViewOpen(false)} />}

      <div className="tabs" role="tablist" aria-label="Project views">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`tab${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t}
            {tab === t && <motion.span layoutId="tab-underline" className="tab-underline" transition={pageTransition} />}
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
          {tab === 'The work' && <WorkView projectId={projectId} snapshot={snapshot} reload={reload} />}
          {tab === 'Result' && <ResultView snapshot={snapshot} messages={messages} />}
          {tab === 'Files' && <GeneralView detail={detail} snapshot={snapshot} filesError={filesError} />}
          {tab === 'How it was made' && (
            <div className="pw-history">
              <AuditTimeline audit={audit} project={snapshot.project} />
              <HandoffLog messages={messages} snapshot={snapshot} />
            </div>
          )}
        </motion.div>

        {/* the live snapshot hangs an open question/approval on `asha` (api/live.ts mapProjectSnapshot),
            so the decision card only reaches the chat if we hand that thread over when there is one.
            Passing detail.chat unconditionally made the card live-dead: it drew only against the mock. */}
        {chatOpen && (
          <ChatPanel
            key="chat"
            thread={detail.asha ?? detail.chat}
            sid={chatSid}
            deptId={detail.deptId}
            onClose={() => setChatOpen(false)}
          />
        )}
      </div>
    </div>
  )
}
