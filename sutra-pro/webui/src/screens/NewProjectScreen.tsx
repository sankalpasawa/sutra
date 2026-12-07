import '../styles/new-project.css'
import '../styles/new-project-drop.css'
// The Budget chip's own look (.bchip*) lives beside the Settings screen's styles, where the chip was
// first used; this form mounts the same component, so it asks for the same sheet (as StartScreen does).
import '../styles/settings-extras.css'
// What a file chip says beside its name (size, kind tile).
import '../styles/new-project-chips.css'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, KeyboardEvent, MouseEvent, ReactElement } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { agentOrgRoute, projectRoute, teamRoute } from '../lib/routes'
import { Icon } from '../components/ui/Icon'
import { BudgetChip } from '../components/ui/BudgetChip'
import { FileChipMarks } from '../components/FileChipMarks'
import {
  ACCESS_WORDS,
  BRIEF_CHARS,
  FOLDER_CHARS,
  NAME_CHARS,
  canCreate,
  checkFiles,
  desktopFolderPicker,
  filesOf,
  hasFiles,
  isWindows,
} from '../api/newProject'
import type { Access } from '../api/newProject'
import { folderSeed, folderSummary } from './start/folderDrop'
import { useNewProject } from '../hooks/useNewProject'
import { AshaDialogue } from './new/AshaDialogue'
import { Confirmation } from './new/Confirmation'
import { useNewProjectStyle } from './new/newProjectStyle'
import { STEP_WORDS, withStop } from './new/words'
import { WhereMenu } from './new/WhereMenu'

/** New project (deck screen 07; named projects D426, D427; project files D451; the first request D326).
 *  The owner names the project (Create stays disabled until they do), may choose a folder of their own
 *  (answering what the team may do in it), may add files, may say what to make first and may set what that
 *  first request may spend (the Budget chip, D423/D516; untouched, the team's own budget applies and nothing
 *  is sent). Create makes the project with no model call; only a written first request starts work. */
export function NewProjectScreen(): ReactElement {
  const { state, create, sendStart, dismissError, reset } = useNewProject()
  const style = useNewProjectStyle()
  /** A folder dropped on Start arrives as `/new?folder=&name=` (start/folderDrop.ts newFolderRoute). It is read ONCE, when the page opens:
   *  the project is named for the folder and lives in it, and the trust question below is still the owner's to answer. */
  const { search } = useLocation()
  const [seed, setSeed] = useState(() => folderSeed(search))
  const [name, setName] = useState(seed?.name ?? '')
  const [folder, setFolder] = useState(seed?.folder ?? '')
  const [access, setAccess] = useState<Access | null>(null)
  /** The trust question re-opened on a folder that already has an answer, so the owner can flip it in one click. */
  const [changingAccess, setChangingAccess] = useState(false)
  const [editingFolder, setEditingFolder] = useState(false)
  const [draft, setDraft] = useState('')
  const [brief, setBrief] = useState('')
  /** D516: the Budget chip's dollars for the first request; null = the team's own (nothing sent). */
  const [usd, setUsd] = useState<number | null>(null)
  /** Bumped after a send, so a new form draws the chip fresh on the team default. */
  const [budgetSeq, setBudgetSeq] = useState(0)
  const [files, setFiles] = useState<File[]>([])
  /** True while a drag carrying files is over the box, so it can say it will take them. */
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  const folderField = useRef<HTMLButtonElement | null>(null)
  const trustFirst = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  /** Who had the focus when the box opened, so closing gives it back (create_project.js:152-158).
   *  Read during the first render: the name field takes the focus on mount, after this. */
  const opener = useRef<Element | null>(null)
  if (opener.current === null && typeof document !== 'undefined') opener.current = document.activeElement
  const navigate = useNavigate()

  const win = isWindows()
  const busy = state.phase === 'working'
  const error = state.phase === 'editing' ? state.error : null
  const problems = checkFiles(files)
  const hasBrief = brief.trim().length > 0
  const asking = Boolean(folder) && (!access || changingAccess)
  const ready = canCreate({ name, folder, access, editingFolder, brief, busy })

  // the trust question takes the focus when it opens, as in the old box (create_project.js:173-174)
  useEffect(() => {
    if (asking) trustFirst.current?.focus()
  }, [asking, folder])

  /** A refusal puts the focus on the field it is about, as the old box re-rendered onto it
   *  (create_project.js:230 — `render(errorField === "folder" ? "cpfolder" : "cpname")`), with the
   *  caret at the end of the name so the owner types on from there. Anything the server did not
   *  pin to a field is the name's: that is the one field it always has. */
  useEffect(() => {
    if (!error) return
    if (error.field === 'folder') {
      folderField.current?.focus()
      return
    }
    const field = nameField.current
    if (!field) return
    field.focus()
    try {
      field.setSelectionRange(field.value.length, field.value.length)
    } catch {
      /* not a field that takes a caret */
    }
  }, [error])

  function clearForm(): void {
    setName('')
    setFolder('')
    setAccess(null)
    setEditingFolder(false)
    setDraft('')
    setBrief('')
    setUsd(null)
    setBudgetSeq((n) => n + 1)
    setFiles([])
    setSeed(null) // the dropped folder was for the project that was just made, not for the next one
  }

  if (state.phase === 'done') {
    return (
      <Confirmation
        result={state.result}
        sending={state.sending}
        onSend={sendStart}
        onOpen={(id) => navigate(projectRoute(id))}
        onTeam={() => navigate(teamRoute(state.result.id))}
        onOrg={() => navigate(agentOrgRoute({ node: state.result.id }))}
        onNew={() => {
          reset()
          clearForm()
        }}
      />
    )
  }

  // Settings > Appearance > New project: the same questions asked one at a time by Asha. It makes the project through the
  // same hook as the form below, so the two send the same requests.
  if (style === 'conversation') {
    return <AshaDialogue seed={seed} state={state} create={create} dismissError={dismissError} onClose={close} />
  }

  function forgetFolderError(): void {
    if (error?.field === 'folder') dismissError()
  }

  async function chooseFolder(): Promise<void> {
    if (busy) return
    forgetFolderError()
    const picker = desktopFolderPicker()
    if (picker) {
      let picked: string | null = null
      try {
        picked = await picker()
      } catch {
        picked = null
      }
      if (picked) {
        setFolder(picked)
        setAccess(null)
      }
      return
    }
    setDraft(folder)
    setEditingFolder(true)
  }

  function confirmDraft(): void {
    const path = draft.trim()
    if (!path) return
    setFolder(path)
    setAccess(null)
    setEditingFolder(false)
  }

  function dropFolder(): void {
    forgetFolderError()
    setFolder('')
    setAccess(null)
  }

  /** The one way in for chosen files, whatever brought them: the picker or a drop. Every file lands
   *  in `files` and is judged by `checkFiles` — nothing is read or sent before Create. */
  function addFiles(picked: File[]): void {
    if (picked.length) setFiles((prev) => [...prev, ...picked])
  }

  function onFiles(e: ChangeEvent<HTMLInputElement>): void {
    addFiles(e.target.files ? Array.from(e.target.files) : [])
    e.target.value = '' // the same file can be picked again
  }

  /** Files dropped on the box, as the old one took them (create_project.js:266-273). */
  function onDragOver(e: DragEvent<HTMLDivElement>): void {
    if (busy || !hasFiles(e.dataTransfer)) return
    e.preventDefault() // without this the browser opens the file instead
    setDragging(true)
  }

  function onDragLeave(e: DragEvent<HTMLDivElement>): void {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
    setDragging(false)
  }

  function onDrop(e: DragEvent<HTMLDivElement>): void {
    if (busy || !hasFiles(e.dataTransfer)) return
    e.preventDefault()
    setDragging(false)
    addFiles(filesOf(e.dataTransfer) ?? [])
  }

  /** An answer to the trust question, the first one or a changed one: the question closes either way. */
  function answerAccess(next: Access): void {
    setAccess(next)
    setChangingAccess(false)
  }

  function submit(): void {
    if (!ready) return
    create({
      name,
      folder,
      access,
      brief,
      // D516: the chip's dollars ride the first request, and only when the owner set an amount and wrote one
      usd: hasBrief ? usd : null,
      files: files.filter((_, i) => !problems[i]),
    })
  }

  /** Close the box: the focus goes back to whatever opened it, then the page behind it comes back
   *  (create_project.js:152-158). Nothing is created, and a run in flight is never abandoned. */
  function close(): void {
    if (busy) return
    const back = opener.current
    if (back instanceof HTMLElement && back !== document.body) {
      try {
        back.focus()
      } catch {
        /* the opener is gone */
      }
    }
    navigate(-1)
  }

  /** A click on the backdrop — the frame around the form, never the form itself — closes the box,
   *  as the old wrapper did (create_project.js:234: `if (e.target === el) close()`). Nothing is
   *  created, and a click that landed on any control inside the form is that control's. */
  function onBackdropClick(e: MouseEvent<HTMLDivElement>): void {
    if (e.target === e.currentTarget) close()
  }

  /** The focusable things of the box, in order (create_project.js:277-281, with the brief as well). */
  function focusables(): HTMLElement[] {
    const root = box.current
    if (!root) return []
    return Array.from(root.querySelectorAll<HTMLElement>('input, textarea, button:not([disabled])')).filter(
      (el) => !el.hidden && el.tabIndex >= 0,
    )
  }

  /** Escape closes, Tab stays inside the box (create_project.js:274-284). An Escape a part of the box
   *  has already answered (the path field, an open popover) is that part's, not the box's. */
  function onBoxKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    if (e.key === 'Escape') {
      if (e.defaultPrevented || box.current?.querySelector('[aria-expanded="true"]')) return
      e.preventDefault()
      close()
      return
    }
    if (e.key !== 'Tab') return
    const list = focusables()
    if (list.length === 0) return
    const first = list[0]
    const last = list[list.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  const example = win ? 'C:\\Users\\you\\Documents\\my-project' : '~/Documents/my-project'
  const goWords = state.phase === 'working' ? STEP_WORDS[state.step] : hasBrief ? 'Create and start' : 'Create project'

  return (
    <div
      className={`np npf${dragging ? ' npf-dragover' : ''}`}
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-labelledby="npf-title"
      onKeyDown={onBoxKeyDown}
      onClick={onBackdropClick}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <form
        className="npf-form"
        aria-busy={busy}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <h1 id="npf-title" className="bric npf-title">
          Create project
        </h1>
        <label htmlFor="npf-name" className="sr-only">
          Project name
        </label>
        <input
          ref={nameField}
          id="npf-name"
          className="npf-name"
          value={name}
          maxLength={NAME_CHARS}
          placeholder="Untitled project"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          readOnly={busy}
          aria-required="true"
          aria-invalid={error?.field === 'name' ? true : undefined}
          aria-describedby={error?.field === 'name' ? 'npf-name-err' : undefined}
          onChange={(e) => {
            setName(e.target.value)
            if (error?.field === 'name') dismissError()
          }}
          onKeyDown={(e) => {
            // Enter in the name field creates, as in the old box (create_project.js:276)
            if (e.key === 'Enter') {
              e.preventDefault()
              submit()
            }
          }}
        />
        {error?.field === 'name' && (
          <p id="npf-name-err" className="npf-err" role="alert">
            {error.message}
          </p>
        )}

        {/* the folder that was dropped on Start: its name, and how many files it holds when the drop could say */}
        {seed && folder === seed.folder && (
          <p className="npf-hint" role="status">
            {folderSummary(seed)}
          </p>
        )}

        {editingFolder ? (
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
                    setEditingFolder(false)
                  }
                }}
              />
              <button type="button" className="btn" disabled={!draft.trim()} onClick={confirmDraft}>
                Use folder
              </button>
              <button type="button" className="btn ghost" onClick={() => setEditingFolder(false)}>
                Cancel
              </button>
            </div>
            <p className="npf-hint">The full path of a folder on this computer, for example {example}</p>
          </>
        ) : asking ? (
          <div className="npf-trust" role="group" aria-labelledby="npf-trust-q">
            <p id="npf-trust-q">
              Allow Sutra Pro&apos;s team to read and edit files in <code>{folder}</code>?
            </p>
            <div className="npf-acts">
              {/* the answer given so far is pressed (the old box's aria-pressed pair, create_project.js:74-77);
                  before any answer neither is, and Read and edit leads as the usual choice */}
              <button
                ref={trustFirst}
                type="button"
                className={`btn${(access ?? 'edit') === 'edit' ? ' primary' : ''}`}
                aria-pressed={access === 'edit'}
                onClick={() => answerAccess('edit')}
              >
                {ACCESS_WORDS.edit}
              </button>
              <button
                type="button"
                className={`btn${access === 'read' ? ' primary' : ''}`}
                aria-pressed={access === 'read'}
                onClick={() => answerAccess('read')}
              >
                {ACCESS_WORDS.read}
              </button>
              {/* a changed mind keeps the folder and its answer; with no answer yet, Cancel drops the folder */}
              <button type="button" className="btn ghost" onClick={access ? () => setChangingAccess(false) : dropFolder}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <WhereMenu
            chipRef={folderField}
            name={name}
            folder={folder}
            access={access}
            busy={busy}
            win={win}
            dialog={desktopFolderPicker() !== null}
            onNew={dropFolder}
            onOwn={() => void chooseFolder()}
            onChangeAccess={() => setChangingAccess(true)}
          />
        )}
        {error?.field === 'folder' && (
          <p className="npf-err" role="alert">
            {error.message}
          </p>
        )}

        <div className="composer np-composer">
          <textarea
            value={brief}
            maxLength={BRIEF_CHARS}
            readOnly={busy}
            onChange={(e) => setBrief(e.target.value)}
            placeholder={seed && folder === seed.folder ? 'What should we do with what is in this folder?' : 'What should we make first? (optional)'}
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
                <span
                  className={`file-chip${problems[i] ? ' npf-chip-bad' : ''}`}
                  key={`${f.name}-${i}`}
                  title={problems[i] || undefined}
                >
                  <Icon name="attach" size={13} />
                  <span className="fc-name">{f.name}</span>
                  {/* the old chip's own two marks (attach_bar.js:59-61), the same component Start's chips use */}
                  <FileChipMarks name={f.name} size={f.size} />
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    disabled={busy}
                    onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {problems.some(Boolean) && (
            <ul className="npf-file-errs">
              {files.map((f, i) =>
                problems[i] ? <li key={`${f.name}-${i}`}>{`Not added: ${f.name}. ${withStop(problems[i])}`}</li> : null,
              )}
            </ul>
          )}

          <div className="composer-tools">
            <input ref={fileInput} type="file" multiple hidden onChange={onFiles} tabIndex={-1} />
            <button
              type="button"
              className="btn ghost icon-only"
              title="Add files, or drop them on this box"
              aria-label="Add files"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
            >
              <Icon name="attach" size={16} />
            </button>
            {/* D423, D516: what the first request may spend, in dollars (API price). The default is every
                team's effective budget; an amount the owner picks rides with this one request as
                `usd_budget`, and nothing is sent when they leave it alone. */}
            {hasBrief && <BudgetChip key={`npf-budget-${budgetSeq}`} onChange={setUsd} />}
            <span className="spacer" />
            {/* The box's own Cancel, beside Create, as in the old one (create_project.js:140-141) */}
            <button type="button" className="btn ghost npf-cancel" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button type="submit" className="btn primary npf-go" disabled={!ready}>
              {goWords}
            </button>
          </div>
        </div>
        {dragging && (
          <p className="npf-hint npf-drop" role="status">
            Drop the files here
          </p>
        )}
        {files.length > 0 && (
          <p className="npf-hint">
            Files are kept with the project. Every run and chat of the project can read them. They stay on this
            computer.
          </p>
        )}
        {error?.field === 'form' && (
          <p className="npf-err" role="alert">
            {error.message}
          </p>
        )}
      </form>
    </div>
  )
}
