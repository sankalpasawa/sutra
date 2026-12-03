import { useState } from 'react'
import type { ReactElement } from 'react'
import { useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { projectDetail } from '../data/mock'
import { DUR, EASE_OUT, pageTransition } from '../motion/transitions'
import { ProjectHeader } from './project/ProjectHeader'
import { GeneralView } from './project/GeneralView'
import { AgentView } from './project/AgentView'
import { WebsiteView } from './project/WebsiteView'
import { ChatPanel } from './project/ChatPanel'

type Tab = 'General' | 'Agent' | 'Website'

/** Project — the work view. Deck screens 00 (General), 03 (Agent), 04 (Website).
 *  Header + tabs + a main pane that changes by tab + a persistent chat column. */
export function ProjectScreen(): ReactElement {
  const { id } = useParams()
  const detail = projectDetail(id)
  const tabs: Tab[] = detail.type === 'website' ? ['Website', 'Agent'] : ['General', 'Agent']
  const [tab, setTab] = useState<Tab>(tabs[0])
  const [chatOpen, setChatOpen] = useState(true)
  const thread = tab === 'General' ? detail.chat : detail.asha ?? detail.chat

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
          key={tab}
          className="proj-main"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DUR.fast, ease: EASE_OUT }}
        >
          {tab === 'General' && <GeneralView detail={detail} />}
          {tab === 'Agent' && <AgentView detail={detail} />}
          {tab === 'Website' && <WebsiteView detail={detail} />}
        </motion.div>

        {chatOpen && <ChatPanel key={tab} thread={thread} onClose={() => setChatOpen(false)} />}
      </div>
    </div>
  )
}
