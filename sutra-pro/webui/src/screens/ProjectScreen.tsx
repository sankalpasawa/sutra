import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link, useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import type { ProjectDetail } from '../api/types'
import { LIVE } from '../api/config'
import { fetchNodeChatSessions } from '../api/chat'
import { useProjectDetail } from '../hooks/useProjectDetail'
import { DUR, EASE_OUT, pageTransition } from '../motion/transitions'
import { ProjectHeader } from './project/ProjectHeader'
import { GeneralView } from './project/GeneralView'
import { AgentView } from './project/AgentView'
import { WebsiteView } from './project/WebsiteView'
import { ChatPanel } from './project/ChatPanel'

type Tab = 'General' | 'Agent' | 'Website'

/** Project — the work view. Deck screens 00 (General), 03 (Agent), 04 (Website).
 *  In the served app it reads the live project (GET /api/projects/{id}); a project
 *  that does not exist says so instead of showing a sample. */
export function ProjectScreen(): ReactElement {
  const { id } = useParams()
  const state = useProjectDetail(id)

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
  return <ProjectView key={state.detail.id} detail={state.detail} />
}

/** Header + tabs + a main pane that changes by tab + a persistent chat column. */
function ProjectView({ detail }: { detail: ProjectDetail }): ReactElement {
  const tabs: Tab[] = detail.type === 'website' ? ['Website', 'Agent'] : ['General', 'Agent']
  const [tab, setTab] = useState<Tab>(tabs[0])
  const [chatOpen, setChatOpen] = useState(true)
  const thread = tab === 'General' ? detail.chat : detail.asha ?? detail.chat

  // The project's live chat is the team's own chat session, keyed on the team/dept id (the
  // snapshot carries no session id). Resolve the writable, active one; until then the panel
  // shows the handed-in thread and the composer stays local (no message is silently dropped).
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

  return (
    <div className="proj">
      <ProjectHeader detail={detail} onToggleChat={() => setChatOpen((o) => !o)} chatOpen={chatOpen} />

      <div className="tabs" role="tablist" aria-label="Project views">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            className={`tab${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
          >
            {t === 'Agent' ? 'The work' : t}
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
          {tab === 'General' && <GeneralView detail={detail} />}
          {tab === 'Agent' && <AgentView detail={detail} onAnswer={() => setChatOpen(true)} />}
          {tab === 'Website' && <WebsiteView detail={detail} />}
        </motion.div>

        {chatOpen && <ChatPanel key={`chat-${tab}`} thread={thread} sid={chatSid} onClose={() => setChatOpen(false)} />}
      </div>
    </div>
  )
}
