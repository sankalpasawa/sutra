import type { ChangeEvent, ReactElement } from 'react'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { ACCESS_WORDS, FOLDER_CHARS, desktopFolderPicker, isWindows, savedIn } from '../../api/newProject'
import type { Access } from '../../api/newProject'

/** The two questions a project is made with — where its work lives, and the files it keeps.
 *
 *  They were written inline on the New project screen (NewProjectScreen.tsx: the folder block, the
 *  file chips, the paperclip); the old UI asked BOTH of them in the one Create project box, which the
 *  org chat's "Name it…" opened too (create_project.js:55-92, :110-123). So the controls live here and
 *  both screens mount the same ones: same words, same markup, one behaviour.
 *
 *  Each piece renders a FRAGMENT — exactly the markup the New project screen had, so its layout and
 *  its `.npf`-scoped styling (styles/new-project.css) are unchanged. A caller outside that screen puts
 *  them inside an element with class `npf` and imports styles/new-project.css. */

const withStop = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`)

export interface FolderPickProps {
  /** The project's name — the "Saved in Documents/Sutra Pro/<name>" line when it has no folder of its own. */
  name: string
  /** The chosen folder, '' for none. */
  folder: string
  /** What the team may do there; null while the trust question is open. */
  access: Access | null
  /** The typed-path field is open with an unconfirmed path (a browser has no folder dialog). The caller
   *  owns this so Create can stay disabled while it is open (canCreate, api/newProject.ts). */
  editing: boolean
  busy?: boolean
  /** A folder and what the team may do in it; ('', null) is no folder of the owner's own. */
  onFolder: (folder: string, access: Access | null) => void
  onEditing: (editing: boolean) => void
  /** Called before the folder changes, so a screen showing a folder refusal can drop it. */
  onTouch?: () => void
}

/** Where the work lives: the desktop app's folder dialog, or a typed path in a browser, then
 *  "Allow Sutra Pro's team to read and edit files in <path>?" (create_project.js:55-78). */
export function FolderPick({
  name,
  folder,
  access,
  editing,
  busy = false,
  onFolder,
  onEditing,
  onTouch,
}: FolderPickProps): ReactElement {
  const [draft, setDraft] = useState('')
  const trustFirst = useRef<HTMLButtonElement>(null)
  const win = isWindows()
  const asking = Boolean(folder) && !access
  const example = win ? 'C:\\Users\\you\\Documents\\my-project' : '~/Documents/my-project'

  // the trust question takes the focus when it opens, as in the old box (create_project.js:173-174)
  useEffect(() => {
    if (asking) trustFirst.current?.focus()
  }, [asking, folder])

  async function choose(): Promise<void> {
    if (busy) return
    onTouch?.()
    const picker = desktopFolderPicker()
    if (picker) {
      let picked: string | null = null
      try {
        picked = await picker()
      } catch {
        picked = null
      }
      if (picked) onFolder(picked, null)
      return
    }
    setDraft(folder)
    onEditing(true)
  }

  function confirmDraft(): void {
    const path = draft.trim()
    if (!path) return
    onFolder(path, null)
    onEditing(false)
  }

  function dropFolder(): void {
    onTouch?.()
    onFolder('', null)
  }

  if (editing) {
    return (
      <>
        <div className="npf-pathrow" role="group" aria-label="Source folder">
          <input
            type="text"
            value={draft}
            maxLength={FOLDER_CHARS}
            placeholder={example}
            aria-label="Source folder path"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                confirmDraft()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                onEditing(false)
              }
            }}
          />
          <button type="button" className="btn" disabled={!draft.trim()} onClick={confirmDraft}>
            Use folder
          </button>
          <button type="button" className="btn ghost" onClick={() => onEditing(false)}>
            Cancel
          </button>
        </div>
        <p className="npf-hint">The full path of a folder on this computer, for example {example}</p>
      </>
    )
  }

  if (asking) {
    return (
      <div className="npf-trust" role="group" aria-labelledby="npf-trust-q">
        <p id="npf-trust-q">
          Allow Sutra Pro&apos;s team to read and edit files in <code>{folder}</code>?
        </p>
        <div className="npf-acts">
          <button ref={trustFirst} type="button" className="btn primary" onClick={() => onFolder(folder, 'edit')}>
            {ACCESS_WORDS.edit}
          </button>
          <button type="button" className="btn" onClick={() => onFolder(folder, 'read')}>
            {ACCESS_WORDS.read}
          </button>
          <button type="button" className="btn ghost" onClick={dropFolder}>
            Cancel
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="npf-where">
      <button
        type="button"
        className="np-folder"
        disabled={busy}
        title={folder ? 'Choose a different folder' : 'Choose a folder'}
        aria-label={
          folder && access
            ? `Folder ${folder}, ${ACCESS_WORDS[access]}. Choose a different folder`
            : `${savedIn(name, win)}. Choose a folder of your own`
        }
        onClick={() => void choose()}
      >
        <Icon name="folder" size={15} />
        {folder && access ? (
          <>
            <span className="npf-path">{folder}</span>
            <span className="npf-access">{ACCESS_WORDS[access]}</span>
          </>
        ) : (
          <span className="npf-saved">{savedIn(name, win)}</span>
        )}
        <Icon name="chevron" size={14} />
      </button>
      {folder && (
        <button
          type="button"
          className="npf-x"
          disabled={busy}
          aria-label="Remove the folder"
          title="Save in Documents/Sutra Pro instead"
          onClick={dropFolder}
        >
          <Icon name="close" size={13} />
        </button>
      )}
    </div>
  )
}

/** The files waiting for the project: one chip each, a refused one marked with why (D451;
 *  create_project.js:80-92). `problems` is checkFiles(files) — '' for a file that can go. */
export function FileChips({
  files,
  problems,
  busy = false,
  onRemove,
}: {
  files: readonly File[]
  problems: readonly string[]
  busy?: boolean
  onRemove: (index: number) => void
}): ReactElement | null {
  if (files.length === 0) return null
  return (
    <>
      <div className="composer-files">
        {files.map((f, i) => (
          <span
            className={`file-chip${problems[i] ? ' npf-chip-bad' : ''}`}
            key={`${f.name}-${i}`}
            title={problems[i] || undefined}
          >
            <Icon name="attach" size={13} />
            <span className="fc-name">{f.name}</span>
            <button type="button" aria-label={`Remove ${f.name}`} disabled={busy} onClick={() => onRemove(i)}>
              <Icon name="close" size={12} />
            </button>
          </span>
        ))}
      </div>
      {problems.some(Boolean) && (
        <ul className="npf-file-errs">
          {files.map((f, i) =>
            problems[i] ? <li key={`${f.name}-${i}`}>{`Not added: ${f.name}. ${withStop(problems[i])}`}</li> : null,
          )}
        </ul>
      )}
    </>
  )
}

/** The paperclip that chooses files, and the hidden input behind it. */
export function AddFilesButton({
  busy = false,
  onPick,
}: {
  busy?: boolean
  onPick: (files: File[]) => void
}): ReactElement {
  const input = useRef<HTMLInputElement>(null)
  function onChange(e: ChangeEvent<HTMLInputElement>): void {
    const picked = e.target.files ? Array.from(e.target.files) : []
    if (picked.length) onPick(picked)
    e.target.value = '' // the same file can be picked again
  }
  return (
    <>
      <input ref={input} type="file" multiple hidden onChange={onChange} tabIndex={-1} />
      <button
        type="button"
        className="btn ghost icon-only"
        title="Add files"
        aria-label="Add files"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        <Icon name="attach" size={16} />
      </button>
    </>
  )
}
