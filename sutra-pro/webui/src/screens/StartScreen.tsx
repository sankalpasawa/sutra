import { useRef, useState } from 'react'
import type { ChangeEvent, ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { LIVE } from '../api/config'
import { createProject } from '../data/source'
import { useSections } from '../hooks/useSections'
import { OrgChat } from './start/OrgChat'

/** Start — the chat-first landing (deck screen 02, "Combined"): one big question
 *  and a rich composer. Three.js-free, fully animated via the route layer.
 *  The composer's controls are live: a file picker that lists attachments, a
 *  scope menu, and submit (which posts in live mode, else opens New project). */
export function StartScreen(): ReactElement {
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [scope, setScope] = useState('All projects')
  const [scopeOpen, setScopeOpen] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const canSend = text.trim().length > 0
  const sections = useSections()
  const scopes = ['All projects', ...sections.map((s) => s.name)]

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

  function onFiles(e: ChangeEvent<HTMLInputElement>): void {
    const picked = e.target.files ? Array.from(e.target.files) : []
    if (picked.length) setFiles((prev) => [...prev, ...picked])
    e.target.value = '' // let the same file be picked again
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

        {files.length > 0 && (
          <div className="composer-files">
            {files.map((f, i) => (
              <span className="file-chip" key={`${f.name}-${i}`}>
                <Icon name="attach" size={13} />
                <span className="fc-name">{f.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                >
                  <Icon name="close" size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="composer-tools">
          <input ref={fileInput} type="file" multiple hidden onChange={onFiles} tabIndex={-1} />
          <button type="button" className="btn ghost" title="Add files" onClick={() => fileInput.current?.click()}>
            <Icon name="attach" size={16} />
            <span className="only-wide">Add files</span>
          </button>

          <div className="scope-wrap">
            <button
              type="button"
              className="ctx-chip"
              aria-haspopup="menu"
              aria-expanded={scopeOpen}
              onClick={() => setScopeOpen((o) => !o)}
            >
              <Icon name="folder" size={14} />
              {scope}
              <Icon name="chevron" size={14} />
            </button>
            {scopeOpen && (
              <div className="scope-menu" role="menu" aria-label="Where this project lives">
                {scopes.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="menuitemradio"
                    aria-checked={scope === s}
                    className={scope === s ? 'on' : ''}
                    onClick={() => {
                      setScope(s)
                      setScopeOpen(false)
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>

          <span className="spacer" />
          <button
            type="button"
            className="btn ghost icon-only"
            aria-label="Project options"
            onClick={() => setScopeOpen((o) => !o)}
          >
            <Icon name="tune" size={16} />
          </button>
          <button type="submit" className="btn primary icon-only" aria-label="Start" disabled={!canSend}>
            <Icon name="send" size={16} />
          </button>
        </div>
      </form>

      <p className="start-hint">Drop a folder anywhere to start from what you have.</p>

      {/* The persistent org-level conversation (cs_org) — parity with the old Home.
          Additive: the composer above still creates a project and navigates away. */}
      <OrgChat />
    </div>
  )
}
