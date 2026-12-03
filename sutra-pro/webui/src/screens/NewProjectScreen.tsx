import { useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { LIVE } from '../api/config'
import { createProject } from '../data/source'

/** New project (deck screen 07): name it, choose where it lives, and say what to
 *  make first. Dropping a folder starts from what you have. */
export function NewProjectScreen(): ReactElement {
  const [text, setText] = useState('')
  const navigate = useNavigate()
  const canSend = text.trim().length > 0

  function submit(): void {
    if (!canSend) return
    const brief = text.trim()
    if (LIVE) {
      createProject(brief).catch(() => {})
      navigate('/')
    } else {
      navigate('/project/gmail-slack')
    }
  }

  return (
    <div className="np">
      <h1 className="np-title bric">Untitled project</h1>
      <button type="button" className="np-folder" title="Choose a folder">
        <Icon name="folder" size={15} />
        Documents / Sutra Pro / Untitled project
        <Icon name="chevron" size={14} />
      </button>

      <form
        className="composer np-composer"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="What should we make first?"
          aria-label="What should we make first?"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="composer-tools">
          <button type="button" className="btn ghost icon-only" title="Add files" aria-label="Add files">
            <Icon name="attach" size={16} />
          </button>
          <span className="budget-chip">$20 budget</span>
          <span className="spacer" />
          <button type="submit" className="btn primary icon-only" aria-label="Start" disabled={!canSend}>
            <Icon name="send" size={16} />
          </button>
        </div>
      </form>
    </div>
  )
}
