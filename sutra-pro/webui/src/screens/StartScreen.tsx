import { useEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { MAX_REQUEST_FILES } from '../api/newProject'
import { whyNoStart } from '../api/orgTeams'
import { isArchivedTeam, sectionOfTeam, toSections } from '../api/sections'
import { Button } from '../components/ui/Button'
import { BudgetChip } from '../components/ui/BudgetChip'
import { shownPlans } from '../components/shell/projectRows'
import { useHere } from '../hooks/useHere'
import { useNewProject } from '../hooks/useNewProject'
import { sectionsStore, useSectionsStore } from '../hooks/useSections'
import { useProjects } from '../hooks/useProjects'
import { useTeamList } from '../hooks/useTeamList'
import { teamRoute } from '../lib/routes'
import { Held } from './new/Held'
import { nameFromRequest } from './new/words'
import { CompanyChat } from './start/CompanyChat'
import { OptionsPick } from './start/OptionsPick'
import { ProjectPick } from './start/ProjectPick'
import { RequestBox } from './start/RequestBox'
import { StartWaits } from './start/StartWaits'
import { Welcome } from './start/Welcome'
import { newFolderRoute } from './start/folderDrop'
import { useKept } from '../lib/keptRequest'
import { sendRequest } from '../lib/sendRequest'
import { useDrop } from './start/useDrop'
import { useRequest } from './start/useRequest'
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
  const [pick, setPick] = useKept('', 'pick', '')
  const { text, setText, usd, setUsd, files, busy, error, setError, send, gate } = useRequest('', pick ? MAX_REQUEST_FILES : undefined)
  const [section, setSection] = useKept<string | null>('', 'section', null)
  const { teams, status } = useTeamList()
  const { doc } = useSectionsStore()
  const options = useRunOptions(pick)
  const project = useNewProject()
  const here = useHere()
  const drop = useDrop(files.add, (path, count, left) => navigate(newFolderRoute(path, count), { state: { left } }), 'A folder starts a project of its own.')

  // what another page gave along (Find its words, the sidebar a section) goes into the box once, and out of the address: on the way back the box is as it was left
  const said = saidOf(given)
  const wanted = params.get('section')
  useEffect(() => {
    if (!said && wanted === null) return
    if (said) setText((now) => (now.trim() ? `${now.trimEnd()}\n\n${said}` : said)) // what stands there already stays
    if (wanted !== null) {
      setSection(wanted)
      setPick('')
    }
    setParams(
      (now) => {
        const next = new URLSearchParams(now)
        next.delete('section')
        return next
      },
      { replace: true, state: null },
    )
  }, [said, wanted, setText, setSection, setPick, setParams])

  // "New" pressed on the page of a project that waits: the next request. The one that waits stands in the box of its project
  const { state: making, again } = project
  const waits = useRef('')
  useEffect(() => {
    if (making.phase !== 'done') waits.current = ''
    else if (!waits.current) waits.current = key
    else if (waits.current !== key) again()
  }, [making.phase, key, again])
  useEffect(() => {
    if (making.phase === 'done' && (making.made.start === 'sent' || (making.made.start === 'none' && making.made.files.every((f) => !f.problem)))) navigate(teamRoute(making.made.id))
  }, [making, navigate])

  const mine = teams.filter((t) => !isArchivedTeam(doc, t.id))
  const plans = shownPlans(useProjects().projects)
  const team = teams.find((t) => t.id === pick)
  // the project was picked before another page was looked at, and is gone since
  const gone = pick !== '' && status === 'ready' && !mine.some((t) => t.id === pick)
  useEffect(() => {
    if (gone) setPick('')
  }, [gone, setPick])
  const sections = toSections(doc)
  const inSection = pick ? sectionOfTeam(doc, pick) : (sections.find((s) => s.id === section)?.id ?? null)
  const choose = (id: string): void => {
    setPick(id)
    setError('')
  }

  async function go(): Promise<void> {
    const brief = text.trim()
    if (pick) {
      const sent = await send(() => sendRequest({ id: pick, name: team?.name ?? pick }, brief, files.good, usd))
      if (sent && here.current) navigate(teamRoute(pick))
      return
    }
    let waiting = ''
    await send(async () => {
      const end = await project.create({ name: nameFromRequest(brief, teams.map((t) => t.name)), folder: '', access: null, brief, usd, files: files.good, section: inSection, ...options.held })
      if (end.phase === 'editing') throw new Error(end.error?.message)
      if (end.phase === 'done' && end.made.start !== 'sent') waiting = end.made.name
    })
    if (waiting && !here.current) setError(`${waiting} is made, but your request did not reach the team. It waits in the project.`)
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
          <RequestBox text={text} onText={setText} files={files} focus={!chat} busy={busy} held={options.busy || (!!team && whyNoStart(team) !== '')} error={error} onSend={() => void go()} placeholder={pick ? 'Say what this project should do next' : undefined}>
            <ProjectPick teams={mine} plans={plans} pick={pick} onPick={choose} onName={() => navigate('/new')} />
            <BudgetChip key={pick} scope={pick} usd={usd} onChange={setUsd} />
            <OptionsPick options={options} sections={sections} section={inSection} onSection={(id) => (pick ? void sectionsStore.move(pick, id) : setSection(id))} />
          </RequestBox>
          <StartWaits asking={gate !== null} project={busy ? undefined : team} />
          <p className="k-t14 k-m" role={drop.note ? 'status' : undefined}>
            {drop.note || 'Or drop a folder here, to start from what you have.'}{' '}
            <Link className="k-lk blue" to="/new">
              Choose one
            </Link>
          </p>
        </div>
        {drop.sign}
      </section>
      {chat && <CompanyChat onClose={() => showChat(false)} />}
      <Welcome />
      {gate}
    </div>
  )
}
