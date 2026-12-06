import '../../styles/project-context.css'
import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { FileGroup, ProjectDetail, ProjectDoc, ProjectFile } from '../../api/types'
import type { ProjectSnapshot } from '../../api/project'
import { Icon } from '../../components/ui/Icon'
import { Pill } from '../../components/ui/Pill'
import { ApiError } from '../../api/client'
import { useProjectContext, type ProjectContextState } from '../../hooks/useProjectContext'
import { Disclosure } from '../../components/ui/Disclosure'
import { AgentStrip, agentCards } from './AgentStrip'
import { MadeFiles } from './MadeFiles'
import { FileView } from './FileView'
import {
  addFile,
  addMemoryLine,
  deleteMemoryLine,
  fileToBase64,
  patchFile,
  putMemory,
  removeAllFiles,
  removeFile,
  saveInstructions,
  setMemoryEnabled,
  type ContextPreview,
  type FilesView,
  type Instructions,
  type Memory,
} from '../../api/projectContext'

const GROUP_LABEL: Record<FileGroup, string> = { documents: 'Documents', code: 'Code', results: 'Results' }
const GROUPS: FileGroup[] = ['documents', 'code', 'results']

const STALE = 'Changed since you opened it. Reload to see the new text.'
const FAILED = 'That did not work. Try again.'
const KIND_WORD: Record<string, string> = { text: 'text', image: 'image', pdf: 'PDF' }
const MODE_WORD: Record<string, string> = {
  whole: 'All the text of these files goes in whole, with every message.',
  excerpts: 'These files are too long to paste whole, so each message gets the parts that match it best.',
  none: 'No file is switched on for this project.',
}
const SOURCE_WORD: Record<string, string> = { run: 'a run', chat: 'a chat', owner: 'you', history: 'earlier history' }

function humanSize(n: number): string {
  if (!Number.isFinite(n) || n < 1024) return `${Math.max(0, Math.round(n || 0))} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}
const errMsg = (e: unknown): string => (e instanceof ApiError || e instanceof Error ? e.message || FAILED : FAILED)
const isStale = (e: unknown): boolean => e instanceof ApiError && e.status === 409

/** "3 files · memory on" — what the project keeps, or the read's state. */
function summaryLine(state: ProjectContextState): string {
  if (state.status === 'loading') return 'Reading the project’s files and memory…'
  if (state.status === 'error') return 'The project’s files and memory couldn’t be read'
  const f = state.data.files.files.length
  const mem = state.data.memory
  const memWord = !mem.enabled ? 'memory off' : mem.entries.length ? 'memory on' : 'memory on, empty'
  const fileWord = f === 0 ? 'No files yet' : `${f} ${f === 1 ? 'file' : 'files'}`
  return `${fileWord} · ${memWord}`
}

/** The project's real files (GET /api/teams/{dept}/files — project_context.py:125,
 *  mapped in useProjectDetail). A row OPENS the file in the viewer beside it, which
 *  reads its text from GET /api/teams/{dept}/files/{fid}/content (D515). */
function FileTree({
  files,
  selectedId,
  onOpen,
  error,
}: {
  files: ProjectFile[]
  selectedId: string
  onOpen: (file: ProjectFile) => void
  error?: string | null
}): ReactElement {
  if (files.length === 0) {
    return (
      <div className="file-tree">
        <div className="ft-title">Your files</div>
        {error ? (
          <p className="ft-empty" role="alert">
            The project’s files could not be read. {error}
          </p>
        ) : (
          <p className="ft-empty">No files yet. The files you add to this project appear here; what the team made is listed above.</p>
        )}
      </div>
    )
  }
  return (
    <div className="file-tree">
      <div className="ft-title">Your files</div>
      {GROUPS.map((g) => {
        const items = files.filter((f) => f.group === g)
        if (items.length === 0) return null
        return (
          <div key={g} className="ft-group">
            <div className="ft-head">{GROUP_LABEL[g]}</div>
            {items.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`ft-row${f.id === selectedId ? ' sel' : ''}`}
                aria-pressed={f.id === selectedId}
                aria-label={`Open ${f.name}`}
                onClick={() => onOpen(f)}
              >
                <Icon name="file" size={14} className="ft-ico" />
                <span className="ft-meta">
                  <span className="ft-name">{f.name}</span>
                  <span className="ft-sub">{f.meta}</span>
                </span>
              </button>
            ))}
          </div>
        )
      })}
    </div>
  )
}

/** Download the brief as a Markdown file — built from the document in the browser,
 *  no endpoint, no server round-trip. */
function downloadDoc(doc: ProjectDoc, projectName: string): void {
  const lines = [`# ${doc.title}`, '', doc.byline, '']
  for (const s of doc.sections) {
    lines.push(`## ${s.heading}`, '', ...s.body, '')
  }
  const slug = (projectName || doc.title || 'brief').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'brief'
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${slug}.md`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function DocViewer({
  doc,
  fileName,
  downloadable,
  projectName,
}: {
  doc: ProjectDoc
  fileName: string
  downloadable: boolean
  projectName: string
}): ReactElement {
  const hasContent = doc.sections.length > 0
  return (
    <div className="doc-view">
      <div className="dv-bar">
        <span className="dv-file">
          <Icon name="file" size={14} />
          {fileName}
        </span>
        {doc.check && <Pill tone="passed">{doc.check}</Pill>}
        <span className="spacer" />
        {(downloadable || hasContent) && (
          <button type="button" className="btn ghost" onClick={() => downloadDoc(doc, projectName)} disabled={!hasContent}>
            Download
          </button>
        )}
      </div>
      <div className="dv-body">
        <article className="dv-doc">
          <h1 className="dv-title bric">{doc.title}</h1>
          <div className="dv-byline">{doc.byline}</div>
          {doc.sections.length === 0 && <p className="dv-empty">Nothing written yet.</p>}
          {doc.sections.map((s, i) => (
            <section key={i}>
              <h2 className="dv-h2 bric">{s.heading}</h2>
              {s.body.map((p, j) => (
                <p key={j}>{p}</p>
              ))}
            </section>
          ))}
        </article>
      </div>
    </div>
  )
}

/* ---------------- the context panel (files, instructions, memory, preview) ---------------- */

function Switch({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}): ReactElement {
  return (
    <label className="pcx-switch">
      <input
        type="checkbox"
        role="switch"
        checked={on}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  )
}

function FilesSection({ dept, files, reload }: { dept: string; files: FilesView; reload: () => void }): ReactElement {
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await fn()
      reload()
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const onPick = async (list: FileList | null): Promise<void> => {
    if (!list || list.length === 0) return
    setBusy(true)
    setError('')
    const failures: string[] = []
    for (const f of Array.from(list)) {
      try {
        await addFile(dept, { name: f.name, contentB64: await fileToBase64(f) })
      } catch (e) {
        failures.push(`${f.name}: ${errMsg(e)}`)
      }
    }
    setBusy(false)
    if (failures.length) setError(failures.join(' '))
    reload()
  }

  return (
    <section className="pcx-sec" aria-labelledby="pcx-files">
      <h3 id="pcx-files">Files</h3>
      <p className="pcx-count" aria-live="polite">
        {files.totals.files} of {files.limits.maxFiles} files, {humanSize(files.totals.bytes)}
      </p>
      {files.files.length === 0 ? (
        <p className="pcx-empty">No files yet. Add the files every run and chat of this project should know.</p>
      ) : (
        <>
          <ul className="pcx-list">
            {files.files.map((f) => {
              const renaming = renamingId === f.id
              const how = f.referenceOnly ? 'reference only: its content is not read' : `${f.chars.toLocaleString()} characters`
              return (
                <li key={f.id} className={`pcx-item${f.enabled ? '' : ' off'}`}>
                  <Switch
                    on={f.enabled}
                    disabled={busy}
                    label={`Use ${f.name} in this project`}
                    onChange={(next) => run(() => patchFile(dept, f.id, { enabled: next }))}
                  />
                  {renaming ? (
                    <>
                      <input
                        className="pcx-inline"
                        value={draft}
                        aria-label={`New name for ${f.name}`}
                        onChange={(e) => setDraft(e.target.value)}
                        autoFocus
                      />
                      <div className="pcx-rowacts">
                        <button
                          type="button"
                          className="pcx-link"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await patchFile(dept, f.id, { name: draft.trim() })
                              setRenamingId(null)
                            })
                          }
                        >
                          Save
                        </button>
                        <button type="button" className="pcx-link" onClick={() => setRenamingId(null)}>
                          Cancel
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="pcx-fname">{f.name}</span>
                      <div className="pcx-rowacts">
                        <button
                          type="button"
                          className="pcx-link"
                          aria-label={`Rename ${f.name}`}
                          onClick={() => {
                            setRenamingId(f.id)
                            setDraft(f.name)
                          }}
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          className="pcx-link danger"
                          aria-label={`Remove ${f.name} from the project`}
                          disabled={busy}
                          onClick={() => run(() => removeFile(dept, f.id))}
                        >
                          Remove
                        </button>
                      </div>
                    </>
                  )}
                  <small className="pcx-small">
                    {KIND_WORD[f.kind] ?? 'file'}, {humanSize(f.size)}, {how}
                  </small>
                </li>
              )
            })}
          </ul>
          <p className="pcx-mode">{MODE_WORD[files.mode] ?? MODE_WORD.none}</p>
        </>
      )}
      {error && (
        <p className="pcx-err" role="alert">
          {error}
        </p>
      )}
      <div className="pcx-acts">
        <button type="button" className="pcx-link" disabled={busy} onClick={() => inputRef.current?.click()}>
          Add files
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          aria-label="Choose files to add to the project"
          onChange={(e) => {
            void onPick(e.target.files)
            e.target.value = ''
          }}
        />
        {files.files.length > 0 &&
          (confirmClear ? (
            <span role="group" aria-label="Remove every file">
              <button
                type="button"
                className="pcx-link danger"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await removeAllFiles(dept)
                    setConfirmClear(false)
                  })
                }
              >
                Yes, remove all
              </button>
              <button type="button" className="pcx-link" onClick={() => setConfirmClear(false)}>
                Keep them
              </button>
            </span>
          ) : (
            <button type="button" className="pcx-link" onClick={() => setConfirmClear(true)}>
              Remove all files
            </button>
          ))}
      </div>
      <p className="pcx-note">Excel and PowerPoint files are not read. PDFs and images are kept for reference only.</p>
    </section>
  )
}

function InstructionsSection({
  dept,
  instructions,
  reload,
}: {
  dept: string
  instructions: Instructions
  reload: () => void
}): ReactElement {
  const [draft, setDraft] = useState(instructions.text)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState(false)
  // the owner is mid-edit and a read brought different text: the draft is kept, and this says so
  const [changedElsewhere, setChangedElsewhere] = useState(false)
  // what the field was last filled from: its text, and its rev (the one a save is checked against)
  const loaded = useRef({ text: instructions.text, rev: instructions.rev })
  const draftRef = useRef(draft)
  draftRef.current = draft
  // the stale-save "Reload" is the owner asking to drop their draft for the server's text
  const discard = useRef(false)

  // a fresh read (e.g. after a reload) replaces the field unless the owner is mid-edit: a draft that
  // differs from the text it was filled from is kept, and "Changed elsewhere" offers the new text
  useEffect(() => {
    const untouched = draftRef.current === loaded.current.text
    if (untouched || discard.current || draftRef.current === instructions.text) {
      loaded.current = { text: instructions.text, rev: instructions.rev }
      setDraft(instructions.text)
      setChangedElsewhere(false)
      setError('')
      setStale(false)
    } else if (instructions.text !== loaded.current.text) {
      setChangedElsewhere(true)
    }
    discard.current = false
  }, [instructions.rev, instructions.text])

  const save = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      // the rev the draft was written against, so text saved elsewhere meanwhile is refused (409), never overwritten
      await saveInstructions(dept, draft, loaded.current.rev)
      setStale(false)
      reload()
    } catch (e) {
      setStale(isStale(e))
      setError(isStale(e) ? STALE : errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="pcx-sec" aria-labelledby="pcx-instr">
      <h3 id="pcx-instr">Instructions</h3>
      <p className="pcx-note">Your words for this project. They go in front of every run and chat of it.</p>
      <textarea
        className="pcx-text"
        rows={5}
        maxLength={instructions.maxChars}
        aria-label="Project instructions"
        aria-describedby="pcx-icount"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <p id="pcx-icount" className="pcx-count">
        {Array.from(draft).length.toLocaleString()} of {instructions.maxChars.toLocaleString()} characters
      </p>
      {error && (
        <p className="pcx-err" role="alert">
          {error}{' '}
          {stale && (
            <button
              type="button"
              className="pcx-link"
              onClick={() => {
                discard.current = true
                reload()
              }}
            >
              Reload
            </button>
          )}
        </p>
      )}
      {changedElsewhere && (
        <p className="pcx-err" role="status">
          Changed elsewhere —{' '}
          <button
            type="button"
            className="pcx-link"
            onClick={() => {
              loaded.current = { text: instructions.text, rev: instructions.rev }
              setDraft(instructions.text)
              setChangedElsewhere(false)
            }}
          >
            Reload
          </button>
        </p>
      )}
      <div className="pcx-acts">
        <button type="button" className="pcx-link" disabled={busy || draft === instructions.text} onClick={save}>
          Save instructions
        </button>
      </div>
    </section>
  )
}

function MemorySection({ dept, memory, reload }: { dept: string; memory: Memory; reload: () => void }): ReactElement {
  const [editingN, setEditingN] = useState<number | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [newLine, setNewLine] = useState('')
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [busy, setBusy] = useState(false)

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError('')
    setStale(false)
    try {
      await fn()
      reload()
    } catch (e) {
      setStale(isStale(e))
      setError(isStale(e) ? STALE : errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const wholeList = (change: (e: MemoryEntryEdit) => MemoryEntryEdit): Array<MemoryEntryEdit> =>
    memory.entries.map((e) => change({ n: e.n, text: e.text, on: e.on }))

  return (
    <section className="pcx-sec" aria-labelledby="pcx-mem">
      <h3 id="pcx-mem">Memory</h3>
      <label className="pcx-switch" style={{ marginBottom: 8 }}>
        <input
          type="checkbox"
          role="switch"
          checked={memory.enabled}
          disabled={busy}
          aria-label="Remember earlier work in this project"
          onChange={(e) => run(() => setMemoryEnabled(dept, e.target.checked))}
        />
        <span className="pcx-note" style={{ margin: 0 }}>
          {memory.enabled ? 'Memory is on' : 'Memory is off: nothing is sent and nothing new is kept'}
        </span>
      </label>
      {memory.entries.length === 0 ? (
        <p className="pcx-empty">Nothing yet. A line is added when a run ends or a chat is archived.</p>
      ) : (
        <ul className="pcx-list">
          {memory.entries.map((e) => {
            const editing = editingN === e.n
            const from = SOURCE_WORD[e.source] ?? ''
            return (
              <li key={e.n} className={`pcx-item${e.on ? '' : ' off'}`}>
                <Switch
                  on={e.on}
                  disabled={busy}
                  label="Remember this line"
                  onChange={(next) => run(() => putMemory(dept, wholeList((x) => (x.n === e.n ? { ...x, on: next } : x)), memory.rev))}
                />
                {editing ? (
                  <>
                    <textarea
                      className="pcx-text"
                      rows={2}
                      value={editDraft}
                      aria-label="Edit this line"
                      onChange={(ev) => setEditDraft(ev.target.value)}
                      autoFocus
                    />
                    <div className="pcx-rowacts">
                      <button
                        type="button"
                        className="pcx-link"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await putMemory(dept, wholeList((x) => (x.n === e.n ? { ...x, text: editDraft.trim() } : x)), memory.rev)
                            setEditingN(null)
                          })
                        }
                      >
                        Save
                      </button>
                      <button type="button" className="pcx-link" onClick={() => setEditingN(null)}>
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="pcx-etxt">{e.text}</span>
                    <div className="pcx-rowacts">
                      <button
                        type="button"
                        className="pcx-link"
                        onClick={() => {
                          setEditingN(e.n)
                          setEditDraft(e.text)
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="pcx-link danger"
                        aria-label="Delete this line"
                        disabled={busy}
                        onClick={() => run(() => deleteMemoryLine(dept, e.n))}
                      >
                        Delete
                      </button>
                    </div>
                    {from && <small className="pcx-small">from {from}</small>}
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {error && (
        <p className="pcx-err" role="alert">
          {error}{' '}
          {stale && (
            <button type="button" className="pcx-link" onClick={reload}>
              Reload
            </button>
          )}
        </p>
      )}
      <div className="pcx-acts">
        <input
          className="pcx-inline"
          value={newLine}
          aria-label="Add a line of your own"
          placeholder="Add a line the project should remember"
          maxLength={memory.entryChars}
          onChange={(e) => setNewLine(e.target.value)}
        />
        <button
          type="button"
          className="pcx-link"
          disabled={busy || !newLine.trim()}
          onClick={() =>
            run(async () => {
              await addMemoryLine(dept, newLine.trim())
              setNewLine('')
            })
          }
        >
          Add
        </button>
      </div>
    </section>
  )
}

interface MemoryEntryEdit {
  n: number
  text: string
  on: boolean
}

function SentSection({ context }: { context: ContextPreview }): ReactElement {
  if (context.off) {
    return (
      <section className="pcx-sec pcx-sent" aria-labelledby="pcx-sent">
        <h3 id="pcx-sent">What will be sent</h3>
        <p className="pcx-empty">Project context is switched off on this computer: nothing of it is sent.</p>
      </section>
    )
  }
  const chat = context.chatStable + (context.chatContext ? `\n\n${context.chatContext}` : '')
  return (
    <section className="pcx-sec pcx-sent" aria-labelledby="pcx-sent">
      <h3 id="pcx-sent">What will be sent</h3>
      <p className="pcx-note">
        Exactly this goes to the model you choose when you ask in this project’s chat ({(context.sizes.chatStable + context.sizes.chatContext).toLocaleString()}{' '}
        characters) and, in a run, this ({context.sizes.runBlock.toLocaleString()} characters).
      </p>
      <details>
        <summary>In a chat</summary>
        <pre className="pcx-pre">
          {chat || 'Nothing: the project has no file, no instructions and nothing remembered.'}
        </pre>
      </details>
      <details>
        <summary>In a run</summary>
        <pre className="pcx-pre">{context.runBlock || 'Nothing.'}</pre>
      </details>
    </section>
  )
}

function ProjectContextPanel({
  projectName,
  state,
  dept,
  reload,
  onClose,
}: {
  projectName: string
  state: ProjectContextState
  dept: string | null
  reload: () => void
  onClose: () => void
}): ReactElement {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="pcx-scrim" onClick={onClose}>
      <div
        className="pcx-card"
        role="dialog"
        aria-modal="true"
        aria-label="Project files and memory"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pcx-head">
          <h2 className="bric">Project files and memory</h2>
          <span className="pcx-sub">{projectName}</span>
          <button ref={closeRef} type="button" className="pcx-close" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={15} />
          </button>
        </div>
        <p className="pcx-intro">
          Files you add are sent to the model you choose (Claude or Codex) when a chat or run uses them.
        </p>
        {state.status === 'loading' && (
          <p className="pcx-state" role="status">
            Loading…
          </p>
        )}
        {state.status === 'error' && (
          <div className="pcx-state" role="alert">
            {state.message}
            <div className="pcx-acts" style={{ justifyContent: 'center' }}>
              <button type="button" className="pcx-link" onClick={reload}>
                Try again
              </button>
            </div>
          </div>
        )}
        {state.status === 'ready' && dept && (
          <>
            <FilesSection dept={dept} files={state.data.files} reload={reload} />
            <InstructionsSection dept={dept} instructions={state.data.instructions} reload={reload} />
            <MemorySection dept={dept} memory={state.data.memory} reload={reload} />
            <SentSection context={state.data.context} />
          </>
        )}
      </div>
    </div>
  )
}

/* ---------------- General ---------------- */

/** General — the project's overview (deck screen 00): a bar for the project's files
 *  and memory, the agent strip (the project's real agents, from the live snapshot), the
 *  file tree, and the open document. A live project opens on the owner's own brief;
 *  clicking a file in the tree opens THAT file in the sandboxed viewer instead, and
 *  Close comes back to the brief. */
export function GeneralView({
  detail,
  snapshot,
  filesError,
}: {
  detail: ProjectDetail
  /** the live snapshot (GET /api/projects/{id}) the agent strip is built from */
  snapshot: ProjectSnapshot
  /** why the project's file list could not be read (useProjectDetail) — so an empty
   *  tree never claims the project has no files when the read simply failed */
  filesError?: string | null
}): ReactElement {
  const docFile = detail.files.find((f) => f.id === detail.doc.id)
  const [panelOpen, setPanelOpen] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const { state, dept, reload } = useProjectContext(detail)
  const open = openId === null ? undefined : detail.files.find((f) => f.id === openId)

  return (
    <div className="general">
      <div className="pcx-bar">
        <span className={`pcx-summary${state.status === 'ready' ? '' : ' muted'}`}>{summaryLine(state)}</span>
        <button type="button" className="btn ghost" onClick={() => setPanelOpen(true)}>
          <Icon name="tune" size={15} />
          Project files &amp; memory
        </button>
      </div>
      <div className="general-extras">
        {agentCards(snapshot).length > 0 && (
          <Disclosure title="The agents of each step" meta={String(agentCards(snapshot).length)}>
            <AgentStrip snapshot={snapshot} />
          </Disclosure>
        )}
        {dept && <MadeFiles dept={dept} />}
      </div>
      <div className="general-work">
        <FileTree
          files={detail.files}
          selectedId={open ? open.id : detail.doc.id}
          onOpen={(f) => setOpenId(f.id)}
          error={filesError}
        />
        {open ? (
          <FileView file={open} state={state} dept={dept} onClose={() => setOpenId(null)} reload={reload} />
        ) : (
          <DocViewer
            doc={detail.doc}
            fileName={docFile?.name ?? detail.doc.title}
            downloadable={Boolean(docFile)}
            projectName={detail.name}
          />
        )}
      </div>
      {panelOpen && (
        <ProjectContextPanel
          projectName={detail.name}
          state={state}
          dept={dept}
          reload={reload}
          onClose={() => setPanelOpen(false)}
        />
      )}
    </div>
  )
}
