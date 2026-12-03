import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { LIVE } from '../api/config'
import { createProject } from '../data/source'

/** New project (deck screen 07): name it, choose where it lives, and say what to
 *  make first. The folder button opens a directory picker; Add files lists
 *  attachments; dropping a folder starts from what you have. */
export function NewProjectScreen(): ReactElement {
  const [text, setText] = useState('')
  const [folder, setFolder] = useState('Documents / Sutra Pro / Untitled project')
  const [files, setFiles] = useState<File[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const canSend = text.trim().length > 0

  useEffect(() => {
    // directory picking needs a non-standard attribute Chromium honours
    folderInput.current?.setAttribute('webkitdirectory', '')
  }, [])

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

  function onFiles(e: ChangeEvent<HTMLInputElement>): void {
    const picked = e.target.files ? Array.from(e.target.files) : []
    if (picked.length) setFiles((prev) => [...prev, ...picked])
    e.target.value = ''
  }

  function onFolder(e: ChangeEvent<HTMLInputElement>): void {
    const picked = e.target.files
    const rel = picked && picked.length ? (picked[0] as File & { webkitRelativePath?: string }).webkitRelativePath : ''
    const top = rel ? rel.split('/')[0] : ''
    if (top) setFolder(top)
    e.target.value = ''
  }

  return (
    <div className="np">
      <h1 className="np-title bric">Untitled project</h1>
      <input ref={folderInput} type="file" hidden onChange={onFolder} tabIndex={-1} />
      <button type="button" className="np-folder" title="Choose a folder" onClick={() => folderInput.current?.click()}>
        <Icon name="folder" size={15} />
        {folder}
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
          <button
            type="button"
            className="btn ghost icon-only"
            title="Add files"
            aria-label="Add files"
            onClick={() => fileInput.current?.click()}
          >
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
