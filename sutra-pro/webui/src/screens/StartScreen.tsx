import { useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent, ClipboardEvent, ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { ApiError } from '../api/client'
import { createProject } from '../api/live'
import { sendOrgMessage } from '../api/orgChat'
import { projectSendRefusal } from '../api/compose'
import { sendToProjectWithBudget } from '../api/runBudget'
import { BudgetChip } from '../components/ui/BudgetChip'
import { sectionsStore, useSectionsStore } from '../hooks/useSections'
import { sectionOfTeam, toSections } from '../api/sections'
import { useTeamList } from '../hooks/useTeamList'
import { teamRoute } from '../lib/routes'
import { useAttachments } from '../hooks/useAttachments'
import { OutputPick } from '../components/OutputPick'
import { AttachButton, AttachmentChips } from '../components/ComposerAttachments'
import { ProjectPicker, pickOf } from './start/ProjectPicker'
import { AshaGreeter, ASHA_PLACEHOLDER } from './start/AshaGreeter'
import { DecideForMe } from './start/DecideForMe'
import { DecidedList } from './start/DecidedList'
import { QuestionsTray } from './start/QuestionsTray'
import { RECENT_KEY, pushRecent, readIds, useStartStyle, writeIds } from '../lib/startPrefs'
import { Welcome } from './start/Welcome'
import {
  FOLDER_HINT,
  FOLDER_NEEDS_DESKTOP,
  FOLDER_NOT_READ,
  countFiles,
  desktopPathReader,
  dragKind,
  newFolderRoute,
  readDrop,
} from './start/folderDrop'
import type { DragKind, DroppedFolder } from './start/folderDrop'
import { LiveChat } from '../components/chat/LiveChat'
import { ORG_SESSION_ID } from '../api/orgChat'
import { AUTO_VALUE, saveLastProject } from '../api/output'
import { fetchLastProject } from '../api/lastProject'
import { hasFiles } from '../api/newProject'
import '../styles/start-home.css'
import '../styles/start-live.css'
// The Budget chip's own look (.bchip*) still lives beside the Settings screen's styles, where the
// chip was first used; the composer mounts the same component, so it asks for the same sheet.
import '../styles/settings-extras.css'

/** The chip's word for a project in no section, and the menu row that files it back there. */
export const ALL_PROJECTS = 'All projects'

/** Start — the chat-first landing (deck screens 02 "Combined", 05 "Calm", 06 "Asha"; the owner picks one in Settings, Appearance, kept in this
 *  browser: lib/startPrefs.ts). Combined is every control and the whole page; Calm is the heading, the box, the budget and one line when questions
 *  wait; Asha is Combined with Asha greeting above the heading and the words of deck 06. A project picker in the heading
 *  decides where a prompt goes: with none picked it goes to the org chat, with one picked it goes
 *  straight to that project. The composer carries files (paperclip, chips, drag/drop/paste, "Add to
 *  project"), an output-type pick and the scope chip, which files the picked project under one of
 *  the owner's sidebar sections (PUT /api/sections). The first-run welcome card and the ongoing
 *  org conversation mount here too. The whole page takes a drop: files attach, and a folder starts the folder-first flow on
 *  New project (desktop app only, start/folderDrop.ts). Every control is live: a send spends quota, so it is reached only by the
 *  owner's own submit. */
export function StartScreen(): ReactElement {
  const [text, setText] = useState('')
  const [pick, setPick] = useState('') // the picked project's team id, or '' for the org chat
  /** What the picked project's next run should make. The value is the engine's own: a change goes
   *  to POST /api/output?dept {type} inside <OutputPick>, which writes the team's
   *  `page.next_settings.J2_OUTPUT` (commands.py:155-163) — the run that POST /api/say?dept starts
   *  below reads it. With no project picked the choice rides the brief itself (`picked` below) and is
   *  also held, then stored on the one picked next instead. */
  const [output, setOutput] = useState(AUTO_VALUE)
  /** D517: the output type the OWNER chose with no project picked, `null` for none chosen (the default the
   *  picker reads from the engine is not a choice and is never sent). It rides the brief on whichever route
   *  the brief takes (POST /api/projects, or POST /api/chats/cs_org/messages with files or a budget) and the
   *  planner gives it to every step the brief fans out to. Per request, like the Budget chip: it is dropped
   *  when a project is picked (that pick is pinned on the team instead) and after a send. */
  const [picked, setPicked] = useState<string | null>(null)
  /** Bumped after an org send: the picker is drawn fresh, back on what the engine says, with the box it rode with. */
  const [outputSeq, setOutputSeq] = useState(0)
  /** true while that pin is in flight: send waits, so the brief can never overtake the choice. */
  const [pinning, setPinning] = useState(false)
  /** D423: the Budget chip's dollars for the NEXT request only; null = the team default rides. */
  const [usd, setUsd] = useState<number | null>(null)
  /** Bumped after a send: the chip goes back to the default with the box it rode with. */
  const [budgetSeq, setBudgetSeq] = useState(0)
  const [scopeOpen, setScopeOpen] = useState(false)
  /** Where the project should live, chosen before one is picked: a section id, null for "All
   *  projects", `undefined` for "nothing chosen". Held, like the output pick above, and written on
   *  the project picked next. */
  const [heldScope, setHeldScope] = useState<string | null | undefined>(undefined)
  /** The Decide for me switch as the engine holds it for the scope; `decide_for_me: true` rides a brief for the org chat (api/startDecide.ts). */
  const [decide, setDecide] = useState(false)
  /** The projects picked lately (this browser's memory), newest first: the picker's RECENT group. */
  const [recent, setRecent] = useState<string[]>(() => readIds(RECENT_KEY))
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const style = useStartStyle()
  const calm = style === 'calm'
  const navigate = useNavigate()
  const { doc: sectionsDoc } = useSectionsStore()
  const { teams, status: teamsStatus } = useTeamList()
  const attach = useAttachments(pick)
  /** The desktop app's way from a dropped folder to its path; null in a browser, where a folder cannot be started. */
  const readPath = useMemo(() => desktopPathReader(), [])
  /** What the drag over the page carries (it draws the overlay), and the one line a drop that could not start a project leaves. */
  const [drag, setDrag] = useState<DragKind | null>(null)
  const [dropNote, setDropNote] = useState('')

  /** The project last picked on this heading (GET /api/teams/last), read once: null until it has been read, '' for none (or a read that
   *  failed). It is applied once, when the team list is in, and never over a pick the owner made first. */
  const [last, setLast] = useState<string | null>(null)
  const lastApplied = useRef(false)
  const ownerPicked = useRef(false)
  useEffect(() => {
    let alive = true
    fetchLastProject().then(
      (id) => alive && setLast(id),
      () => alive && setLast(''),
    )
    return () => {
      alive = false
    }
  }, [])
  useEffect(() => {
    if (lastApplied.current || last === null || teamsStatus !== 'ready') return
    lastApplied.current = true
    // a stale id (the project was deleted since) is ignored: the heading stays plain
    const id = pickOf(teams, last)
    if (id && !ownerPicked.current) {
      setPick(id)
      // the project last picked (kept on the server) starts the recent list on a browser that has none yet
      setRecent((prev) => {
        if (prev.length > 0) return prev
        const next = pushRecent(prev, id)
        writeIds(RECENT_KEY, next)
        return next
      })
    }
  }, [last, teams, teamsStatus])

  /** Where the project lives: the sidebar section the picked project is filed under, or — with none
   *  picked — the one being held for the project picked next. null is "All projects". The chip below
   *  writes it with PUT /api/sections (api/sections.py:35-37) through the one sections store the
   *  sidebar's own "File under…" uses. */
  const sections = toSections(sectionsDoc)
  const filedUnder = pick ? sectionOfTeam(sectionsDoc, pick) : (heldScope ?? null)
  const scope = sections.find((s) => s.id === filedUnder)?.name ?? ALL_PROJECTS
  const blocked = attach.blocked()
  const canSend = text.trim().length > 0 && !sending && !pinning && blocked === ''

  /** The chip's pick is spent: back to the team default, and the chip is drawn fresh. */
  function resetBudget(): void {
    setUsd(null)
    setBudgetSeq((n) => n + 1)
  }

  function choosePick(id: string): void {
    ownerPicked.current = true
    setPick(id)
    setPicked(null) // a pick made for the org brief is not the project's (its own is pinned on its team)
    setError('')
    setScopeOpen(false) // the open menu was about the project that was picked before
    // a section chosen before any project was picked is written on this one now (PUT /api/sections)
    if (id && heldScope !== undefined) {
      const out = sectionsStore.move(id, heldScope)
      setHeldScope(undefined)
      if (!out.ok) setError(out.problem)
    }

    // remember the project picked on the start heading (PUT /api/teams/last), and in the picker's recent group
    saveLastProject(id).catch(() => {})
    if (id) {
      setRecent((prev) => {
        const next = pushRecent(prev, id)
        writeIds(RECENT_KEY, next)
        return next
      })
    }
  }

  async function submit(): Promise<void> {
    if (!canSend) return
    const brief = text.trim()
    const refs = attach.refs()
    setError('')
    const pickedName = teams.find((t) => t.id === pick)?.name ?? pick

    if (pick) {
      // a prompt for a named project goes straight to it (POST /api/say?dept), then its page opens.
      setSending(true)
      try {
        // D423: the chip's dollars ride with this one request (POST /api/say?dept {usd_budget})
        await sendToProjectWithBudget(pick, brief, refs, usd)
        attach.reset()
        setText('')
        resetBudget()
        navigate(teamRoute(pick))
      } catch (err) {
        const status = err instanceof ApiError ? err.status : undefined
        setError(projectSendRefusal(status, pickedName))
        if (status === 403) setPick('')
      } finally {
        setSending(false)
      }
      return
    }

    // no project: the brief goes to the org chat (cs_org), which plans it into projects.
    setSending(true)
    try {
      // D423: a chosen budget rides with the request through the org chat's own route
      // (POST /api/chats/cs_org/messages {usd_budget}), which is also the only one that takes the
      // composer's files. With no amount and no files the plain project start stays. (POST
      // /api/projects carries `usd_budget` too since D516; the New project form is what uses it.)
      // D517: the owner's output pick rides BOTH routes (StartBody.output, ChatPost.output); with
      // none chosen, or `auto`, no key is sent.
      if (refs.length > 0 || usd !== null) {
        await sendOrgMessage(brief, refs, usd, picked, decide)
      } else {
        await createProject(brief, picked, decide)
      }
      attach.reset()
      setText('')
      resetBudget()
      setPicked(null)
      setOutput(AUTO_VALUE)
      setOutputSeq((n) => n + 1)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'That did not work. Try again.')
    } finally {
      setSending(false)
    }
  }

  /** A drag that carries files is the page's (without this the browser opens the file). A folder is promised only where one can be
   *  started: in a browser the overlay says it will attach files, which is all it can do. */
  function onDragOver(e: DragEvent): void {
    const kind = dragKind(e.dataTransfer)
    if (!kind) return
    e.preventDefault()
    setDropNote('')
    setDrag(kind === 'folder' && readPath ? 'folder' : 'files')
  }
  function onDragLeave(e: DragEvent): void {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return // moving between parts of the page, not leaving it
    setDrag(null)
  }
  function onDrop(e: DragEvent): void {
    if (!hasFiles(e.dataTransfer)) return
    e.preventDefault()
    setDrag(null)
    const dropped = readDrop(e.dataTransfer) // synchronous: the browser empties the drop when this handler returns
    const [folder] = dropped.folders
    if (folder && readPath) {
      void startFromFolder(folder, readPath)
      return
    }
    if (folder) setDropNote(FOLDER_NEEDS_DESKTOP)
    if (dropped.files.length) attach.addFiles(dropped.files)
  }
  /** A dropped folder starts the folder-first flow: the New project page, with the folder and its name already filled in. */
  async function startFromFolder(folder: DroppedFolder, pathOf: (file: File) => string): Promise<void> {
    const path = pathOf(folder.file)
    if (!path) {
      setDropNote(FOLDER_NOT_READ)
      return
    }
    navigate(newFolderRoute(path, await countFiles(folder.entry)))
  }
  function onPaste(e: ClipboardEvent): void {
    const files = e.clipboardData?.files ? Array.from(e.clipboardData.files) : []
    if (files.length) {
      e.preventDefault()
      attach.addFiles(files)
    }
  }

  return (
    <div className="start-frame" onDragEnter={onDragOver} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="start">
        <Welcome />

        {style === 'asha' && <AshaGreeter />}

        <ProjectPicker
          teams={teams}
          pick={pick}
          recent={recent}
          headline={style === 'asha' ? 'build' : 'make'}
          onPick={choosePick}
          onNew={() => navigate('/new')}
          onFiles={(id) => navigate(teamRoute(id))}
        />

        <form
          className="composer"
          onPaste={onPaste}
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              style === 'asha'
                ? ASHA_PLACEHOLDER
                : pick
                  ? 'Say what this project should do next…'
                  : 'Describe what you want: a café website, an inbox agent, a hiring report…'
            }
            aria-label="Describe what to make"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                void submit()
              }
            }}
          />

          <AttachmentChips files={attach.files} canPromote={pick !== ''} onRemove={attach.removeFile} onPromote={attach.promote} />

          {blocked && (
            <p className="composer-note" role="status">
              {blocked}
            </p>
          )}
          {error && (
            <p className="composer-note composer-note-bad" role="alert">
              {error}
            </p>
          )}

          {/* One wrapping toolbar of equal 36px controls (styles/layout.css `.tb` / `.ctl`): at a narrow width it
              takes a second row instead of squeezing a label, and the output pick's hint is its own full-width line. */}
          <div className="composer-tools tb">
            <AttachButton onPick={attach.addFiles} />

            {!calm && (
              <OutputPick
                key={`output-${outputSeq}`}
                dept={pick}
                value={output}
                onChange={setOutput}
                onPending={setPinning}
                picked={picked}
                onPick={setPicked}
              />
            )}

            {/* D423: what this run may spend, in dollars (API price). The default is the picked
                project's own effective budget, or every team's with none picked; a pick rides with
                this one request. */}
            <BudgetChip
              key={`budget-${pick}-${budgetSeq}`}
              scope={pick}
              source={pick ? 'team' : 'default'}
              onChange={setUsd}
            />

            {/* Decide for me: the team picks the suggested answer and keeps going; money and approvals still come to the owner. */}
            {!calm && <DecideForMe dept={pick} onChange={setDecide} />}

            {/* Where this project lives: the sidebar section the project is filed under. The rows are
                the owner's own sections (GET /api/sections), and a pick is a real write —
                sectionsStore.move → PUT /api/sections with the whole document (api/sections.py:35-37),
                the same store and the same route the sidebar's own "File under…" uses. With no project
                picked yet the choice is held and written on the one picked next, exactly as the output
                pick above is. */}
            {!calm && (
              <div className="scope-wrap">
                <button
                  type="button"
                  className="ctx-chip ctl"
                  aria-haspopup="menu"
                  aria-expanded={scopeOpen}
                  title="Where this project lives"
                  onClick={() => setScopeOpen((o) => !o)}
                >
                  <Icon name="folder" size={14} />
                  <span className="lbl">{scope}</span>
                  <Icon name="chevron" size={14} />
                </button>
                {scopeOpen && (
                  <div className="scope-menu" role="menu" aria-label="Where this project lives">
                    {[{ id: '', name: ALL_PROJECTS }, ...sections].map((s) => (
                      <button
                        key={s.id || '+all'}
                        type="button"
                        role="menuitemradio"
                        aria-checked={(filedUnder ?? '') === s.id}
                        className={(filedUnder ?? '') === s.id ? 'on' : ''}
                        onClick={() => {
                          setScopeOpen(false)
                          const to = s.id === '' ? null : s.id
                          if (!pick) {
                            setHeldScope(to)
                            return
                          }
                          const out = sectionsStore.move(pick, to)
                          if (!out.ok) setError(out.problem)
                        }}
                      >
                        {s.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button type="submit" className="btn primary ctl ctl-icon tb-end" aria-label="Start" disabled={!canSend}>
              <Icon name="send" size={16} />
            </button>
          </div>
        </form>

        {readPath && <p className="start-hint">{FOLDER_HINT}</p>}
        {dropNote && (
          <p className="start-hint" role="status">
            {dropNote}
          </p>
        )}

        {/* What waits for the owner and what Sutra answered alone: closed until opened (Calm keeps one line). */}
        <QuestionsTray variant={calm ? 'line' : 'tray'} />
        {!calm && <DecidedList />}

        {/* The persistent org-level conversation (cs_org) — parity with the old Home (home.js #schat),
            on the app's ONE chat component. It was a second live-chat stack (screens/start/OrgChat.tsx
            + hooks/useOrgChat.ts); both are gone. <LiveChat variant="org"> reads the same
            GET /api/chats/cs_org (+ /messages), streams the reply, shows the agent's phase, and its
            composer opens on "Tell the team" — POST /api/chats/cs_org/messages, the staged path the
            old composer opened on too (home.js:557 `mode: "team"`, labelled "Plan with Sutra"). */}
        {!calm && (
          <div className="start-org">
            <LiveChat variant="org" sid={ORG_SESSION_ID} who="Sutra" blurb="Your company's chat agent" />
          </div>
        )}
      </div>
      {drag && (
        <div className="start-drop" role="status">
          <strong>{drag === 'folder' ? 'Drop to start a project from this folder' : 'Drop files to attach them'}</strong>
          <span>Your originals stay where they are.</span>
        </div>
      )}
    </div>
  )
}
