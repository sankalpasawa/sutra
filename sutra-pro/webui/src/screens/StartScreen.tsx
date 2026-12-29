import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { isArchivedTeam, sectionOfTeam, toSections } from '../api/sections'
import { Button } from '../components/ui/Button'
import { BudgetChip } from '../components/ui/BudgetChip'
import { useNewProject } from '../hooks/useNewProject'
import { sectionsStore, useSectionsStore } from '../hooks/useSections'
import { useTeamList } from '../hooks/useTeamList'
import { teamRoute } from '../lib/routes'
import { Held } from './new/Held'
import { nameFromRequest } from './new/words'
import { CompanyChat } from './start/CompanyChat'
import { OptionsPick } from './start/OptionsPick'
import { ProjectPick } from './start/ProjectPick'
import { RequestBox } from './start/RequestBox'
import { Welcome } from './start/Welcome'
import { newFolderRoute } from './start/folderDrop'
import { sendRequest } from './start/sendRequest'
import { useDrop } from './start/useDrop'
import { useGate } from './start/useGate'
import { useRequestFiles } from './start/useRequestFiles'
import { useRunOptions } from './start/useRunOptions'
import '../styles/start-page.css'

/** The words another page gives the box: the Find window ("Start a new project with …"). */
const saidOf = (state: unknown): string => (state !== null && typeof state === 'object' && typeof (state as { say?: unknown }).say === 'string' ? (state as { say: string }).say : '')

/** Start: one box for the next request. Without a project it makes one, named from the request, because every request belongs to one project
 *  (D708); with one it goes straight there. What must be there first (Claude, the closed room) is asked for when the request is sent, and the
 *  request goes on by itself. The chat with the Chief of Staff opens at the right (`?chat=1`); `?section=` puts the new project in a section. */
export function StartScreen(): ReactElement {
  const navigate = useNavigate()
  const { state: given, key } = useLocation()
  const [params, setParams] = useSearchParams()
  const [text, setText] = useState(() => saidOf(given))
  const [pick, setPick] = useState('')
  const [usd, setUsd] = useState<number | null>(null)
  const [section, setSection] = useState<string | null>(params.get('section'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { teams } = useTeamList()
  const { doc } = useSectionsStore()
  const files = useRequestFiles()
  const options = useRunOptions(pick)
  const { pass, gate } = useGate()
  const project = useNewProject()
  const drop = useDrop(files.add, (path, count) => navigate(newFolderRoute(path, count), { state: { say: text } }))

  // the same page opened again from somewhere else: its words and its section
  const wanted = params.get('section')
  useEffect(() => {
    const said = saidOf(given)
    if (said) setText(said)
  }, [key, given])
  useEffect(() => {
    if (wanted === null) return
    setSection(wanted)
    setPick('')
  }, [wanted, key])

  const { state: making } = project
  useEffect(() => {
    if (making.phase === 'editing' && making.error) {
      setError(making.error.message)
      setBusy(false)
    } else if (making.phase === 'done' && (making.made.start === 'sent' || (making.made.start === 'none' && making.made.files.every((f) => !f.problem)))) navigate(teamRoute(making.made.id))
  }, [making, navigate])

  const mine = teams.filter((t) => !isArchivedTeam(doc, t.id))
  const sections = toSections(doc)
  const inSection = pick ? sectionOfTeam(doc, pick) : (sections.find((s) => s.id === section)?.id ?? null)
  const choose = (id: string): void => {
    setPick(id)
    setError('')
  }

  async function send(): Promise<void> {
    if (busy || options.busy) return
    const brief = text.trim()
    setBusy(true)
    setError('')
    project.dismissError()
    try {
      if (!(await pass())) return setBusy(false)
      if (pick) {
        await sendRequest({ id: pick, name: teams.find((t) => t.id === pick)?.name ?? pick }, brief, files.good, usd)
        return navigate(teamRoute(pick))
      }
      project.create({ name: nameFromRequest(brief, teams.map((t) => t.name)), folder: '', access: null, brief, usd, files: files.good, section: inSection, ...options.held })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.')
      setBusy(false)
    }
  }

  if (making.phase === 'done' && making.made.start !== 'sent') return <Held made={making.made} busy={making.busy} onRetry={project.retry} onStart={project.start} />

  const chat = params.get('chat') === '1'
  const showChat = (on: boolean): void =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (on) next.set('chat', '1')
        else next.delete('chat')
        return next
      },
      { replace: true, state: given },
    )
  return (
    <div className="k-screen">
      <section className="k-pg st" aria-label="Start" {...drop.on}>
        {!chat && (
          <Button look="ghost" icon="msg" className="st-chat" title="Ask about any project, or tell every team something" onClick={() => showChat(true)}>
            Company chat
          </Button>
        )}
        <div className="st-in">
          <h1 className="st-h1">What should we make next?</h1>
          <RequestBox text={text} onText={setText} files={files} focus={!chat} busy={busy} error={error} onSend={() => void send()} placeholder={pick ? 'Say what this project should do next' : undefined}>
            <ProjectPick teams={mine} pick={pick} onPick={choose} onName={() => navigate('/new', { state: { say: text } })} />
            <BudgetChip key={pick} scope={pick} usd={usd} onChange={setUsd} />
            <OptionsPick options={options} sections={sections} section={inSection} onSection={(id) => (pick ? void sectionsStore.move(pick, id) : setSection(id))} />
          </RequestBox>
          <p className="k-t14 k-m" role={drop.note ? 'status' : undefined}>
            {drop.note || 'Or drop a folder here, to start from what you have.'}{' '}
            <Link className="k-lk blue" to="/new" state={{ say: text }}>
              Choose one
            </Link>
          </p>
        </div>
        {drop.over && (
          <div className="st-drop" role="status">
            <b>{drop.over === 'folder' ? 'Drop it to start a project from this folder' : 'Drop them to take them along'}</b>
            <span className="k-m">Your own files stay where they are.</span>
          </div>
        )}
      </section>
      {chat && <CompanyChat onClose={() => showChat(false)} />}
      <Welcome />
      {gate}
    </div>
  )
}
