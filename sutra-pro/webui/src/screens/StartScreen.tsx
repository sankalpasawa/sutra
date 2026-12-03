import { useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { LIVE } from '../api/config'
import { createProject } from '../data/source'

/** Start — the chat-first landing (deck screen 02, "Combined"): one big question
 *  and a rich composer. Three.js-free, fully animated via the route layer. */
export function StartScreen(): ReactElement {
  const [text, setText] = useState('')
  const navigate = useNavigate()
  const canSend = text.trim().length > 0

  function submit(): void {
    if (!canSend) return
    const brief = text.trim()
    if (LIVE) {
      // POST the brief; the new project appears in the sidebar via the SSE refetch.
      createProject(brief).catch(() => {})
      navigate('/')
    } else {
      navigate('/new')
    }
  }

  return (
    <div className="start">
      <h1 className="bric">What should we make next?</h1>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Describe what you want: a café website, an inbox agent, a hiring report…"
          aria-label="Describe what to make"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="composer-tools">
          <button type="button" className="btn ghost" title="Add files">
            <Icon name="attach" size={16} />
            <span className="only-wide">Add files</span>
          </button>
          <button type="button" className="ctx-chip" title="Choose where this lives">
            <Icon name="folder" size={14} />
            All projects
            <Icon name="chevron" size={14} />
          </button>
          <span className="spacer" />
          <button type="button" className="btn ghost icon-only" aria-label="Options">
            <Icon name="tune" size={16} />
          </button>
          <button type="submit" className="btn primary icon-only" aria-label="Start" disabled={!canSend}>
            <Icon name="send" size={16} />
          </button>
        </div>
      </form>

      <p className="start-hint">Drop a folder anywhere to start from what you have.</p>
    </div>
  )
}
