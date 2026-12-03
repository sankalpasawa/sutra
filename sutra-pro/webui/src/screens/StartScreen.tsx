import { useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'

const SUGGESTIONS = [
  'A Slack bot that summarizes my inbox',
  'A pricing page for a new product',
  'An onboarding checklist for new hires',
]

/** Start — the chat-first landing ("Asha greets" + "What should we make next?").
 *  First pass; refined against the deck in chunk 2. */
export function StartScreen(): ReactElement {
  const [text, setText] = useState('')
  const navigate = useNavigate()
  const canSend = text.trim().length > 0

  function submit(): void {
    if (!canSend) return
    // TODO(chunk-4): POST the brief to start a project via /api; for now, open
    // the new-project flow so the path is wired end to end.
    navigate('/new')
  }

  return (
    <div className="start">
      <div className="start-greet">
        <span className="avatar bric" aria-hidden="true">
          A
        </span>
        Asha, your Client Lead
      </div>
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
          placeholder="Describe it in a line, or drop a folder to start from what you have…"
          aria-label="Describe what to make"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="composer-tools">
          <button type="button" className="btn ghost">
            <Icon name="attach" size={16} />
            Add files
          </button>
          <span className="hint">or drop a folder anywhere</span>
          <span className="spacer" />
          <button type="submit" className="btn primary" disabled={!canSend}>
            <Icon name="send" size={16} />
            Start
          </button>
        </div>
      </form>

      <div className="suggestions">
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" className="chip" onClick={() => setText(s)}>
            {s}
          </button>
        ))}
      </div>
    </div>
  )
}
