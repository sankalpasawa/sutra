import { useState } from 'react'
import type { ReactElement } from 'react'
import { useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { mockProjects } from '../data/mock'
import { Placeholder } from '../components/common/Placeholder'
import { DUR, EASE_OUT, pageTransition } from '../motion/transitions'

const TABS = ['General', 'Agent', 'Website'] as const
type Tab = (typeof TABS)[number]

/** Project — General / Agent / Website views (deck screens 00/01/03/04).
 *  Shell + tabs now; the views themselves are built in chunk 2. */
export function ProjectScreen(): ReactElement {
  const { id } = useParams()
  const project = mockProjects.find((p) => p.id === id)
  const [tab, setTab] = useState<Tab>('General')

  return (
    <>
      <div className="topbar">
        <div>
          <h1 className="bric">{project?.name ?? 'Project'}</h1>
          <div className="sub">Chat with the five agents, watch the work, and open what they ship.</div>
        </div>
      </div>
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
            {tab === t && (
              <motion.span layoutId="tab-underline" className="tab-underline" transition={pageTransition} />
            )}
          </button>
        ))}
      </div>
      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          className="tab-body"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: DUR.fast, ease: EASE_OUT }}
        >
          <Placeholder kicker="Chunk 2" title={`${tab} view`}>
            Built from the deck in chunk 2 — chat with an agent, "the five agents", Outputs and the Viewer.
          </Placeholder>
        </motion.div>
      </AnimatePresence>
    </>
  )
}
