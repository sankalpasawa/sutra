import '../../styles/new-project-asha.css'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, ReactElement, ReactNode } from 'react'
import { Avatar, AGENT_COLOR } from '../../components/ui/Avatar'
import { BudgetChip } from '../../components/ui/BudgetChip'
import { ClampText } from '../../components/ui/ClampText'
import { FileChipMarks } from '../../components/FileChipMarks'
import { Icon } from '../../components/ui/Icon'
import {
  ACCESS_WORDS,
  BRIEF_CHARS,
  FOLDER_CHARS,
  NAME_CHARS,
  canCreate,
  checkFiles,
  cleanName,
  desktopFolderPicker,
  isWindows,
  savedIn,
  sutraFolder,
} from '../../api/newProject'
import type { Access } from '../../api/newProject'
import type { CreateRequest, NewProjectState } from '../../hooks/useNewProject'
import type { FolderSeed } from '../start/folderDrop'
import { STEP_WORDS, withStop } from './words'

/** The four things Asha asks, in order. */
type Step = 'name' | 'where' | 'make' | 'review'
const ORDER: readonly Step[] = ['name', 'where', 'make', 'review']

const ASK: Record<Step, string> = {
  name: 'Let’s set it up. What should we call the project?',
  where: 'Where should the work live?',
  make: 'What should we make first? You can skip this and just make the project.',
  review: 'That is everything I need. Shall I make it?',
}

/** New project as a conversation (deck screen 08, chosen in Settings > Appearance > New project): Asha asks the same questions the
 *  form has, one at a time, in the chat's own look. She is a script, not a model: nothing is called and no quota is spent until Create.
 *
 *  Create is `useNewProject().create` with the same request the form builds, so the two send the same calls
 *  (POST /api/teams, one POST /api/teams/{id}/files per file, then POST /api/say?dept= to the new team for a written request, D708). Back, and Change on an
 *  earlier answer, edit what was said; nothing is made until the owner says to on the last card. */
export function AshaDialogue({
  seed,
  state,
  create,
  dismissError,
  onClose,
}: {
  /** A folder dropped on Start (`/new?folder=&name=`): the project is named for it and lives in it, and the trust question is still asked. */
  seed: FolderSeed | null
  state: NewProjectState
  create: (req: CreateRequest) => void
  dismissError: () => void
  onClose: () => void
}): ReactElement {
  const [step, setStep] = useState<Step>('name')
  const [name, setName] = useState(seed?.name ?? '')
  const [folder, setFolder] = useState(seed?.folder ?? '')
  const [access, setAccess] = useState<Access | null>(null)
  const [typing, setTyping] = useState(false)
  const [draft, setDraft] = useState('')
  const [brief, setBrief] = useState('')
  const [usd, setUsd] = useState<number | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const now = useRef<HTMLLIElement>(null)
  const win = isWindows()
  const busy = state.phase === 'working'
  const error = state.phase === 'editing' ? state.error : null
  const problems = checkFiles(files)
  const hasBrief = brief.trim().length > 0
  const asking = Boolean(folder) && !access
  const made = sutraFolder(name, win)
  const ready = canCreate({ name, folder, access, editingFolder: typing, brief, busy })

  // the question that is open takes the focus, so the owner types or presses on
  useEffect(() => {
    now.current?.querySelector<HTMLElement>('[data-first]')?.focus()
  }, [step, asking, typing])

  // a refusal goes back to the question it is about, with the server's sentence under it
  useEffect(() => {
    if (!error) return
    if (error.field === 'name') setStep('name')
    else if (error.field === 'folder') setStep('where')
  }, [error])

  function go(next: Step): void {
    if (busy) return
    setTyping(false)
    setStep(next)
  }

  function back(): void {
    const at = ORDER.indexOf(step)
    if (at > 0) go(ORDER[at - 1])
  }

  function answerName(): void {
    if (!cleanName(name)) return
    go('where')
  }

  function newFolder(): void {
    if (error?.field === 'folder') dismissError()
    setFolder('')
    setAccess(null)
    go('make')
  }

  async function ownFolder(): Promise<void> {
    if (error?.field === 'folder') dismissError()
    const picker = desktopFolderPicker()
    if (!picker) {
      setDraft(folder)
      setTyping(true)
      return
    }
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
  }

  function useTyped(): void {
    const path = draft.trim()
    if (!path) return
    setFolder(path)
    setAccess(null)
    setTyping(false)
  }

  function answerAccess(next: Access): void {
    setAccess(next)
    go('make')
  }

  function onFiles(e: ChangeEvent<HTMLInputElement>): void {
    const picked = e.target.files ? Array.from(e.target.files) : []
    if (picked.length) setFiles((prev) => [...prev, ...picked])
    e.target.value = '' // the same file can be picked again
  }

  function submit(): void {
    if (!ready) return
    create({ name, folder, access, brief, usd: hasBrief ? usd : null, files: files.filter((_, i) => !problems[i]) })
  }

  /** What the owner said to a question already asked, in their own bubble; null for one not answered yet. */
  function said(s: Step): ReactNode {
    if (s === 'name') return cleanName(name)
    if (s === 'where') {
      if (folder && access) return `${folder} (${ACCESS_WORDS[access]})`
      return made ? `A new folder in Sutra’s folder: ${made}` : 'A new folder in Sutra’s folder'
    }
    if (s === 'make') {
      const n = files.filter((_, i) => !problems[i]).length
      const extra = n > 0 ? ` (${n === 1 ? '1 file' : `${n} files`} to add)` : ''
      return hasBrief ? (
        <>
          <ClampText text={brief.trim()} lines={5}>
            {brief.trim()}
          </ClampText>
          {extra && <span className="npd-extra">{extra.trim()}</span>}
        </>
      ) : (
        `Nothing yet, just make the project.${extra}`
      )
    }
    return null
  }

  const at = ORDER.indexOf(step)
  const sentence = error ? error.message : ''

  return (
    <div className="np npf npd">
      <section className="npd-chat" aria-labelledby="npd-title">
        <h1 id="npd-title" className="bric npd-title">
          What are we making?
        </h1>
        <ol className="npd-log" aria-live="polite">
          {ORDER.slice(0, at).map((s) => (
            <li key={s} className="npd-turn">
              <Asha>{ASK[s]}</Asha>
              <div className="npd-me">
                <div className="npd-bubble npd-bubble-me">{said(s)}</div>
                <button type="button" className="npd-change" disabled={busy} onClick={() => go(s)}>
                  Change<span className="sr-only"> your answer to: {ASK[s]}</span>
                </button>
              </div>
            </li>
          ))}

          <li className="npd-turn" ref={now}>
            <Asha>{ASK[step]}</Asha>

            {step === 'name' && (
              <div className="npd-input">
                <label htmlFor="npd-name" className="sr-only">
                  Project name
                </label>
                <input
                  id="npd-name"
                  data-first
                  value={name}
                  maxLength={NAME_CHARS}
                  placeholder="Untitled project"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={error?.field === 'name' ? true : undefined}
                  onChange={(e) => {
                    setName(e.target.value)
                    if (error?.field === 'name') dismissError()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      answerName()
                    }
                  }}
                />
                <button type="button" className="btn primary" disabled={!cleanName(name)} onClick={answerName}>
                  Next
                </button>
              </div>
            )}

            {step === 'where' && !asking && !typing && (
              <div className="npd-choices" role="group" aria-label="Where the work lives">
                <button type="button" data-first className="btn npd-choice" aria-pressed={!folder} onClick={newFolder}>
                  <span className="npd-choice-title">A new folder in Sutra&apos;s folder</span>
                  <span className="npd-choice-sub">{made ? `Made at ${made}` : savedIn(name, win)}</span>
                </button>
                <button type="button" className="btn npd-choice" aria-pressed={Boolean(folder)} onClick={() => void ownFolder()}>
                  <span className="npd-choice-title">A folder I already have</span>
                  <span className="npd-choice-sub">
                    {desktopFolderPicker()
                      ? 'For work on files that are already on this computer'
                      : 'A browser has no folder dialog: you type the full path of the folder'}
                  </span>
                </button>
              </div>
            )}

            {step === 'where' && typing && (
              <div className="npd-input" role="group" aria-label="Source folder">
                <input
                  type="text"
                  data-first
                  value={draft}
                  maxLength={FOLDER_CHARS}
                  placeholder={win ? 'C:\\Users\\you\\Documents\\my-project' : '~/Documents/my-project'}
                  aria-label="Source folder path"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      useTyped()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setTyping(false)
                    }
                  }}
                />
                <button type="button" className="btn primary" disabled={!draft.trim()} onClick={useTyped}>
                  Use folder
                </button>
                <button type="button" className="btn ghost" onClick={() => setTyping(false)}>
                  Cancel
                </button>
              </div>
            )}

            {step === 'where' && asking && !typing && (
              <>
                <div className="npd-bubble npd-bubble-me">{folder}</div>
                <Asha>{`Can the team change files in ${folder}?`}</Asha>
                <div className="npd-choices npd-row" role="group" aria-label="What the team may do in the folder">
                  <button type="button" data-first className="btn primary" onClick={() => answerAccess('edit')}>
                    {ACCESS_WORDS.edit}
                  </button>
                  <button type="button" className="btn" onClick={() => answerAccess('read')}>
                    {ACCESS_WORDS.read}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      setFolder('')
                      setAccess(null)
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}

            {step === 'make' && (
              <div className="npd-make">
                <textarea
                  data-first
                  value={brief}
                  maxLength={BRIEF_CHARS}
                  placeholder="In your own words: a cafe website with the menu and opening hours…"
                  aria-label="What should we make first?"
                  rows={3}
                  onChange={(e) => setBrief(e.target.value)}
                />
                {files.length > 0 && (
                  <div className="composer-files">
                    {files.map((f, i) => (
                      <span className={`file-chip${problems[i] ? ' npf-chip-bad' : ''}`} key={`${f.name}-${i}`} title={problems[i] || undefined}>
                        <Icon name="attach" size={13} />
                        <span className="fc-name">{f.name}</span>
                        <FileChipMarks name={f.name} size={f.size} />
                        <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}>
                          <Icon name="close" size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {problems.some(Boolean) && (
                  <ul className="npf-file-errs">
                    {files.map((f, i) => (problems[i] ? <li key={`${f.name}-${i}`}>{`Not added: ${f.name}. ${withStop(problems[i])}`}</li> : null))}
                  </ul>
                )}
                <div className="npd-tools">
                  <input ref={fileInput} type="file" multiple hidden onChange={onFiles} tabIndex={-1} />
                  <button type="button" className="btn ghost icon-only" aria-label="Add files" title="Add files" onClick={() => fileInput.current?.click()}>
                    <Icon name="attach" size={16} />
                  </button>
                  {hasBrief && <BudgetChip onChange={setUsd} />}
                  <span className="spacer" />
                  <button type="button" className="btn primary" onClick={() => go('review')}>
                    {hasBrief ? 'Next' : 'Skip this'}
                  </button>
                </div>
              </div>
            )}

            {step === 'review' && (
              <dl className="npd-card">
                <div>
                  <dt>Name</dt>
                  <dd>{cleanName(name)}</dd>
                </div>
                <div>
                  <dt>Keep the work in</dt>
                  <dd>{folder && access ? `${folder} (${ACCESS_WORDS[access]})` : made || savedIn(name, win)}</dd>
                </div>
                <div>
                  <dt>First request</dt>
                  <dd>{hasBrief ? brief.trim() : 'None yet'}</dd>
                </div>
                {files.length > 0 && (
                  <div>
                    <dt>Files</dt>
                    <dd>{files.filter((_, i) => !problems[i]).length}</dd>
                  </div>
                )}
              </dl>
            )}

            {busy && state.phase === 'working' && (
              <p className="npd-working" role="status">
                {STEP_WORDS[state.step]}
              </p>
            )}
            {sentence && (
              <p className="npf-err npd-err" role="alert">
                {sentence}
              </p>
            )}

            <div className="npd-foot">
              {step === 'review' && (
                <button type="button" className="btn primary" disabled={!ready} onClick={submit}>
                  {hasBrief ? 'Create and start' : 'Create project'}
                </button>
              )}
              {at > 0 && (
                <button type="button" className="btn ghost" disabled={busy} onClick={back}>
                  Back
                </button>
              )}
              <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>
                Cancel
              </button>
            </div>
          </li>
        </ol>
      </section>
    </div>
  )
}

/** One line of Asha's: her mark and a bubble. */
function Asha({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className="npd-asha">
      <Avatar initials="A" color={AGENT_COLOR.identity} size={28} />
      <div className="npd-bubble">
        <span className="sr-only">Asha: </span>
        {children}
      </div>
    </div>
  )
}
