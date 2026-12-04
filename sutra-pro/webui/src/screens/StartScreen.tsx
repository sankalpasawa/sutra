import { useRef, useState } from 'react'
import type { DragEvent, ClipboardEvent, ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../components/ui/Icon'
import { LIVE } from '../api/config'
import { ApiError } from '../api/client'
import { createProject } from '../data/source'
import { sendOrgMessage } from '../api/orgChat'
import { projectSendRefusal } from '../api/compose'
import { sendToProjectWithBudget } from '../api/runBudget'
import { BudgetChip } from '../components/ui/BudgetChip'
import { useSections } from '../hooks/useSections'
import { useProjects } from '../hooks/useProjects'
import { useAttachments } from '../hooks/useAttachments'
import { OutputPick } from '../components/OutputPick'
import { AttachButton, AttachmentChips } from '../components/ComposerAttachments'
import { ProjectPicker } from './start/ProjectPicker'
import { Welcome } from './start/Welcome'
import { LiveChat } from '../components/chat/LiveChat'
import { ORG_SESSION_ID, orgChatFallback } from '../api/orgChat'
import { AUTO_VALUE, saveLastProject } from '../api/output'
import '../styles/start-home.css'
import '../styles/start-live.css'
// The Budget chip's own look (.bchip*) still lives beside the Settings screen's styles, where the
// chip was first used; the composer mounts the same component, so it asks for the same sheet.
import '../styles/settings-extras.css'

/** Start — the chat-first landing (deck screen 02, "Combined"). A project picker in the heading
 *  decides where a prompt goes: with none picked it goes to the org chat, with one picked it goes
 *  straight to that project. The composer carries files (paperclip, chips, drag/drop/paste, "Add to
 *  project") and an output-type pick. The first-run welcome card and the ongoing org conversation
 *  mount here too. Every control is live (RULE 1: a send spends quota, so it is reached only by the
 *  owner's own submit; it opens no network in vite dev / tests). */
export function StartScreen(): ReactElement {
  const [text, setText] = useState('')
  const [pick, setPick] = useState('') // the picked project's team id, or '' for the org chat
  /** What the picked project's next run should make. The value is the engine's own: a change goes
   *  to POST /api/output?dept {type} inside <OutputPick>, which writes the team's
   *  `page.next_settings.J2_OUTPUT` (commands.py:155-163) — the run that POST /api/say?dept starts
   *  below reads it. With no project picked the choice is held and stored on the one picked next. */
  const [output, setOutput] = useState(AUTO_VALUE)
  /** true while that pin is in flight: send waits, so the brief can never overtake the choice. */
  const [pinning, setPinning] = useState(false)
  /** D423: the Budget chip's dollars for the NEXT request only; null = the team default rides. */
  const [usd, setUsd] = useState<number | null>(null)
  /** Bumped after a send: the chip goes back to the default with the box it rode with. */
  const [budgetSeq, setBudgetSeq] = useState(0)
  const [scope, setScope] = useState('All projects')
  const [scopeOpen, setScopeOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const sections = useSections()
  const { projects } = useProjects()
  const attach = useAttachments(pick)
  const dropRef = useRef<HTMLFormElement>(null)

  const scopes = ['All projects', ...sections.map((s) => s.name)]
  const blocked = attach.blocked()
  const canSend = text.trim().length > 0 && !sending && !pinning && blocked === ''

  /** The chip's pick is spent: back to the team default, and the chip is drawn fresh. */
  function resetBudget(): void {
    setUsd(null)
    setBudgetSeq((n) => n + 1)
  }

  function choosePick(id: string): void {
    setPick(id)
    setError('')
    // remember the project picked on the start heading (PUT /api/teams/last); no-op in !LIVE
    if (LIVE) saveLastProject(id).catch(() => {})
  }

  async function submit(): Promise<void> {
    if (!canSend) return
    const brief = text.trim()
    const refs = attach.refs()
    setError('')
    const pickedName = projects.find((p) => p.id === pick)?.name ?? pick

    if (pick) {
      // a prompt for a named project goes straight to it (POST /api/say?dept), then its page opens.
      if (!LIVE) {
        navigate(`/project/${pick}`)
        return
      }
      setSending(true)
      try {
        // D423: the chip's dollars ride with this one request (POST /api/say?dept {usd_budget})
        await sendToProjectWithBudget(pick, brief, refs, usd)
        attach.reset()
        setText('')
        resetBudget()
        navigate(`/project/${pick}`)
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
    if (!LIVE) {
      navigate('/new')
      return
    }
    setSending(true)
    try {
      // D423: a chosen budget rides with the request through the org chat's own route
      // (POST /api/chats/cs_org/messages {usd_budget}), which is also the only one that takes the
      // composer's files. With no amount and no files the plain project start stays. (POST
      // /api/projects carries `usd_budget` too since D516; the New project form is what uses it.)
      if (refs.length > 0 || usd !== null) {
        await sendOrgMessage(brief, refs, usd)
      } else {
        await createProject(brief)
      }
      attach.reset()
      setText('')
      resetBudget()
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'That did not work. Try again.')
    } finally {
      setSending(false)
    }
  }

  function onDrop(e: DragEvent): void {
    const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : []
    if (files.length) {
      e.preventDefault()
      attach.addFiles(files)
    }
  }
  function onPaste(e: ClipboardEvent): void {
    const files = e.clipboardData?.files ? Array.from(e.clipboardData.files) : []
    if (files.length) {
      e.preventDefault()
      attach.addFiles(files)
    }
  }

  return (
    <div className="start">
      <Welcome />

      <ProjectPicker
        projects={projects}
        pick={pick}
        onPick={choosePick}
        onNew={() => choosePick('')}
        onFiles={(id) => navigate(`/project/${id}`)}
      />

      <form
        className="composer"
        ref={dropRef}
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) e.preventDefault()
        }}
        onDrop={onDrop}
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
            pick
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

        <div className="composer-tools">
          <AttachButton onPick={attach.addFiles} />

          <OutputPick dept={pick} value={output} onChange={setOutput} onPending={setPinning} />

          {/* D423: what this run may spend, in dollars (API price). The default is the picked
              project's own effective budget, or every team's with none picked; a pick rides with
              this one request. */}
          <BudgetChip
            key={`budget-${pick}-${budgetSeq}`}
            scope={pick}
            source={pick ? 'team' : 'default'}
            onChange={setUsd}
          />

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
          <button type="submit" className="btn primary icon-only" aria-label="Start" disabled={!canSend}>
            <Icon name="send" size={16} />
          </button>
        </div>
      </form>

      <p className="start-hint">Drop a folder anywhere to start from what you have.</p>

      {/* The persistent org-level conversation (cs_org) — parity with the old Home (home.js #schat),
          on the app's ONE chat component. It was a second live-chat stack (screens/start/OrgChat.tsx
          + hooks/useOrgChat.ts); both are gone. <LiveChat variant="org"> reads the same
          GET /api/chats/cs_org (+ /messages), streams the reply, shows the agent's phase, and its
          composer opens on "Tell the team" — POST /api/chats/cs_org/messages, the staged path the
          old composer opened on too (home.js:557 `mode: "team"`, labelled "Plan with Sutra"). */}
      <div className="start-org">
        {/* the sample thread is built only with no backend (RULE 1); the served app reads cs_org. */}
        <LiveChat variant="org" sid={ORG_SESSION_ID} who="Sutra" blurb="Your company's chat agent" fallback={LIVE ? undefined : orgChatFallback()} />
      </div>
    </div>
  )
}
