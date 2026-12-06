import type { ChangeEvent, ReactElement } from 'react'
import { useRef } from 'react'
import { Icon } from './ui/Icon'
import { FileChipMarks } from './FileChipMarks'
import type { ComposerFile } from '../api/attachments'

/** The composer's attach bar (old start_files.js / attach_bar.js chips): the paperclip button, a
 *  hidden file input, and one chip per picked file showing its upload state, a remove, and — when a
 *  project is picked — "Add to project". Drag/drop and paste are wired on the composer form by the
 *  caller (which calls `onPick`), so the whole box takes a drop. */
export function AttachButton({ onPick }: { onPick: (files: File[]) => void }): ReactElement {
  const input = useRef<HTMLInputElement>(null)
  function onChange(e: ChangeEvent<HTMLInputElement>): void {
    const picked = e.target.files ? Array.from(e.target.files) : []
    if (picked.length) onPick(picked)
    e.target.value = '' // let the same file be picked again
  }
  return (
    <>
      <input ref={input} type="file" multiple hidden tabIndex={-1} aria-label="Choose files to attach" onChange={onChange} />
      <button type="button" className="btn ghost ctl" title="Attach files" onClick={() => input.current?.click()}>
        <Icon name="attach" size={16} />
        <span className="lbl only-wide">Add files</span>
      </button>
    </>
  )
}

export function AttachmentChips({
  files,
  canPromote,
  onRemove,
  onPromote,
}: {
  files: ComposerFile[]
  /** a project is picked, so a ready file may be kept with it. */
  canPromote: boolean
  onRemove: (key: string) => void
  onPromote: (key: string) => void
}): ReactElement | null {
  if (files.length === 0) return null
  return (
    <div className="composer-files" role="status" aria-label="Attached files">
      {files.map((f) => (
        <span className={`file-chip file-chip-${f.status}`} key={f.key} title={f.error ?? f.name}>
          <Icon name={f.kind === 'image' ? 'file' : 'attach'} size={13} />
          <span className="fc-name">{f.name}</span>
          <FileChipMarks name={f.name} size={f.size} />
          {f.status === 'uploading' && <span className="fc-state">uploading…</span>}
          {f.status === 'error' && (
            <span className="fc-state fc-state-bad">{f.error ?? 'failed'}</span>
          )}
          {f.status === 'ready' && canPromote && !f.inProject && (
            <button type="button" className="fc-promote" onClick={() => onPromote(f.key)}>
              Add to project
            </button>
          )}
          {f.status === 'ready' && f.inProject && <span className="fc-state fc-state-ok">in project</span>}
          <button type="button" className="fc-remove" aria-label={`Remove ${f.name}`} onClick={() => onRemove(f.key)}>
            <Icon name="close" size={12} />
          </button>
        </span>
      ))}
    </div>
  )
}
