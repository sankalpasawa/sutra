import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactElement } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FOLDER_CHARS, NAME_CHARS, canCreate, desktopFolderPicker, isWindows, sutraFolder } from '../api/newProject'
import type { Access } from '../api/newProject'
import { toSections } from '../api/sections'
import { Button, LinkButton } from '../components/ui/Button'
import { BudgetChip } from '../components/ui/BudgetChip'
import { Page } from '../components/ui/Page'
import { Field, Picks, Seg } from '../components/ui/controls'
import { useNewProject } from '../hooks/useNewProject'
import { useSectionsStore } from '../hooks/useSections'
import { teamRoute } from '../lib/routes'
import { Held } from './new/Held'
import { OptionsPick } from './start/OptionsPick'
import { RequestBox } from './start/RequestBox'
import { folderBasename, folderSeed } from './start/folderDrop'
import { useDrop } from './start/useDrop'
import { useGate } from './start/useGate'
import { useRequestFiles } from './start/useRequestFiles'
import { useRunOptions } from './start/useRunOptions'
import '../styles/start-page.css'

/** New project: its name, where its files live and what the team may do there, and a first request that may stay empty. The project is made without
 *  a model call; only a first request starts work, and what it needs (Claude, the closed room) is asked for before anything is made. A folder that
 *  was dropped on Start arrives in the address (`?folder=&name=&files=`), the words of the box in the state of the page. */
export function NewProjectScreen(): ReactElement {
  const navigate = useNavigate()
  const { search, state: given } = useLocation()
  const [seed] = useState(() => folderSeed(search))
  const [name, setName] = useState(seed?.name ?? '')
  const [own, setOwn] = useState(seed !== null)
  const [folder, setFolder] = useState(seed?.folder ?? '')
  const [count, setCount] = useState<number | null>(seed?.files ?? null)
  const [access, setAccess] = useState<Access>('edit')
  const [typing, setTyping] = useState(false)
  const [brief, setBrief] = useState(() => String((given as { say?: string } | null)?.say ?? ''))
  const [usd, setUsd] = useState<number | null>(null)
  const [section, setSection] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const nameBox = useRef<HTMLInputElement>(null)
  const { doc } = useSectionsStore()
  const files = useRequestFiles()
  const options = useRunOptions('')
  const { pass, gate } = useGate()
  const { state, create, start, retry, dismissError } = useNewProject()

  const take = (path: string, n: number | null): void => {
    setOwn(true)
    setFolder(path)
    setCount(n)
    setTyping(false)
    setName((now) => now || folderBasename(path))
    dismissError()
  }
  const drop = useDrop(files.add, take)
  useEffect(() => nameBox.current?.focus(), [])
  useEffect(() => {
    if (state.phase === 'editing' && state.error?.field === 'name') nameBox.current?.focus()
    if (state.phase === 'done' && (state.made.start === 'sent' || (state.made.start === 'none' && state.made.files.every((f) => !f.problem)))) navigate(teamRoute(state.made.id))
  }, [state, navigate])

  if (state.phase === 'done' && state.made.start !== 'sent') return <Held made={state.made} busy={state.busy} onRetry={retry} onStart={start} />

  const busy = asking || state.phase === 'working'
  const error = state.phase === 'editing' ? state.error : null
  const ready = canCreate({ name, folder: own ? folder : '', access, editingFolder: own && !folder.trim(), brief, busy })

  /** The folder dialog of the desktop app; a browser has none, so there the path is written. */
  async function chooseFolder(): Promise<void> {
    const picker = desktopFolderPicker()
    if (!picker) return setTyping(true)
    const path = await picker().catch(() => null)
    if (path) take(path, null)
  }
  function pickPlace(place: 'new' | 'own'): void {
    setOwn(place === 'own')
    dismissError()
    if (place === 'own' && !folder) void chooseFolder()
  }
  async function submit(): Promise<void> {
    if (!ready) return
    setAsking(true)
    const go = brief.trim() === '' || (await pass())
    setAsking(false)
    if (go) create({ name, folder: own ? folder.trim() : '', access: own ? access : null, brief, usd: brief.trim() ? usd : null, files: files.good, section, ...options.held })
  }

  const example = isWindows() ? 'D:\\Work\\Bookings' : '~/Documents/Bookings'
  return (
    <Page label="New project" title="New project">
      <div className="nw" {...drop.on}>
        <h1 className="st-h1">Name it, and say where its files live.</h1>
        <Field label="Name" error={error?.field === 'name' ? error.message : undefined}>
          <input
            ref={nameBox}
            className="k-in"
            aria-label="Name"
            aria-invalid={error?.field === 'name' || undefined}
            value={name}
            maxLength={NAME_CHARS}
            autoComplete="off"
            spellCheck={false}
            readOnly={busy}
            onChange={(e) => {
              setName(e.target.value)
              dismissError()
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              void submit()
            }}
          />
        </Field>
        <Field label="Where its files live" error={error?.field === 'folder' ? error.message : drop.note || undefined}>
          <Picks
            cols
            label="Where its files live"
            value={own ? 'own' : 'new'}
            disabled={busy}
            options={[
              { value: 'new', label: 'A new folder', sub: sutraFolder(name, isWindows()) || 'In Documents, with the name of the project' },
              { value: 'own', label: 'A folder I already have', sub: folder ? `${folder}${count === null ? '' : `, ${count === 1 ? '1 file' : `${count} files`}`}` : 'The team works on what is there' },
            ]}
            onChange={pickPlace}
          />
        </Field>
        {own && (
          <div className="k-cd nw-own">
            {typing || !folder ? (
              <form
                className="k-row nw-path"
                onSubmit={(e: FormEvent<HTMLFormElement>) => {
                  e.preventDefault()
                  const path = String(new FormData(e.currentTarget).get('path') ?? '').trim()
                  if (path) take(path, null)
                }}
              >
                <input className="k-in" name="path" aria-label="The full path of the folder" placeholder={`The full path, like ${example}`} defaultValue={folder} maxLength={FOLDER_CHARS} autoComplete="off" spellCheck={false} autoFocus={typing} />
                {desktopFolderPicker() && (
                  <Button icon="folder" onClick={() => void chooseFolder()}>
                    Choose
                  </Button>
                )}
                <Button type="submit">Use it</Button>
              </form>
            ) : (
              <>
                <div className="k-gr">
                  <div className="k-t14 k-b5">What may the team do there?</div>
                  <div className="k-t13 k-m">It never goes outside this folder.</div>
                </div>
                <Seg
                  small
                  label="What the team may do there"
                  value={access}
                  options={[
                    { value: 'edit', label: 'Read and change' },
                    { value: 'read', label: 'Only read' },
                  ]}
                  onChange={setAccess}
                />
                <Button look="ghost" icon="folder" disabled={busy} onClick={() => void chooseFolder()}>
                  Another folder
                </Button>
              </>
            )}
          </div>
        )}
        <Field
          label={
            <>
              What should we make first? <span className="k-m nw-light">You can leave this empty.</span>
            </>
          }
        >
          <RequestBox text={brief} onText={setBrief} files={files} rows={2} busy={busy} onEnter={() => void submit()}>
            <BudgetChip usd={usd} onChange={setUsd} />
            <OptionsPick options={options} sections={toSections(doc)} section={section} onSection={setSection} />
          </RequestBox>
        </Field>
        {error?.field === 'form' && (
          <p className="k-t13 k-bad" role="alert">
            {error.message}
          </p>
        )}
        <div className="nw-foot">
          <LinkButton look="ghost" to="/">
            Cancel
          </LinkButton>
          <Button look="primary" disabled={!ready} onClick={() => void submit()}>
            {state.phase === 'working' ? 'Making it…' : brief.trim() ? 'Create and start' : 'Create'}
          </Button>
        </div>
        {drop.over && (
          <div className="st-drop" role="status">
            <b>{drop.over === 'folder' ? 'Drop it to use this folder' : 'Drop them to take them along'}</b>
            <span className="k-m">Your own files stay where they are.</span>
          </div>
        )}
      </div>
      {gate}
    </Page>
  )
}
