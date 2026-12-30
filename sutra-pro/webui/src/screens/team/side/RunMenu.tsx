import { useState } from 'react'
import type { ReactElement } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { showArtifactInFolder } from '../../../api/catalog'
import { saveAsRecipe } from '../../../api/recipes'
import { planOf, taskOfRun } from '../../../api/runPanels'
import { isArchivedOnItsOwn, sectionOfTeam } from '../../../api/sections'
import { archiveHref, copyText, fetchFolderPath } from '../../../api/teamExports'
import { DeleteProject } from '../../../components/shell/projectParts'
import { Button, IconButton } from '../../../components/ui/Button'
import { Menu } from '../../../components/ui/Menu'
import type { MenuEntry } from '../../../components/ui/Menu'
import { Toast } from '../../../components/ui/Toast'
import { sectionsStore, useSectionsStore } from '../../../hooks/useSections'
import { useTeamList } from '../../../hooks/useTeamList'
import { knowsRoute, reportRoute, teamRoute } from '../../../lib/routes'
import { useRun } from '../RunContext'
import { flowsIn } from '../map/nest'
import { StartOver } from './StartOver'
import { StopQuestion } from './StopRun'

const BUSY = 'It is at work. Stop it first.'

/** The "…" of a run's bar, with everything that can be done with the project, and the questions before something is lost. `onRename` puts a box in the
 *  place of the project's name (RenameProject). */
export function RunMenu({ onRename }: { onRename: () => void }): ReactElement {
  const { deptId, name, dept, run, state, chat, made, nest, standing, archived, go, reload } = useRun()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const sections = useSectionsStore()
  const teams = useTeamList()
  const [asking, setAsking] = useState<'stop' | 'over' | 'delete' | null>(null)
  const [note, setNote] = useState('')

  const begun = chat.length > 0 || state.saved !== ''
  const working = state.status === 'running'
  const results = made?.deliverables ?? []
  // the folder is opened at a file of the run: a result, or while there is none, what a workflow has written
  const first = results[0]?.file || results[0]?.name || (nest ? flowsIn(nest.root).flatMap((n) => n.flow?.files ?? [])[0]?.path : undefined)
  const any = first !== undefined || (made?.records ?? 0) > 0
  const at = sectionOfTeam(sections.doc, deptId)
  const away = isArchivedOnItsOwn(sections.doc, deptId)
  const ofRun = run ?? state.runId

  async function openFolder(): Promise<void> {
    if (!first) return
    const answer = await showArtifactInFolder(deptId, first, ofRun)
    if (!answer.ok) setNote(answer.error || 'The folder could not be opened.')
  }
  async function copyFolder(): Promise<void> {
    try {
      const path = await fetchFolderPath(deptId)
      if (!path) return setNote('This project has no folder yet.')
      setNote((await copyText(path)) ? `Copied ${path}` : `It could not be copied. The folder is ${path}`)
    } catch {
      setNote('The folder could not be read. Try again.')
    }
  }
  async function recipe(): Promise<void> {
    try {
      const plan = await planOf(deptId)
      if (!plan) return setNote('This work was asked for in its own chat, so there is no list of steps to make a recipe of.')
      navigate('/recipes', { state: { recipeDraft: await saveAsRecipe(plan), recipeDraftFrom: name } })
    } catch {
      setNote('The recipe could not be made. Try again.')
    }
  }
  const report = (): Promise<void> => taskOfRun(deptId, ofRun).then((task) => navigate(reportRoute(task)), () => navigate(reportRoute()))
  const move = (id: string | null): void => {
    const where = sections.doc.sections.find((s) => s.id === id)?.name
    sectionsStore.move(deptId, id, where ? `${name} is in ${where}.` : `${name} is in no section.`)
  }

  const items: Array<MenuEntry | false> = [
    !archived && { label: 'Rename', icon: 'pen', onPick: onRename },
    !archived && {
      label: 'Move to a section',
      icon: 'folder',
      off: sections.status === 'ready' ? undefined : 'Your sections could not be read',
      itemsLabel: 'Move to a section',
      items: [...sections.doc.sections.map((s) => ({ label: s.name, on: at === s.id, onPick: () => move(s.id) })), { label: 'No section', on: at === null, onPick: () => move(null) }],
    },
    !archived && '-',
    { label: 'What the team knows', sub: 'Your files, rules and what it remembers', icon: 'note', to: knowsRoute(deptId) },
    // after "Start over" nothing has begun yet, and the run before stands there
    (begun || !!dept.last_task_id) && { label: 'Earlier versions and runs', icon: 'history', onPick: () => go({ side: 'earlier', of: '' }) },
    begun && { label: 'All activity', icon: 'pulse', onPick: () => go({ side: 'activity', of: '' }) },
    begun && { label: 'Run report', sub: 'Time, money and faults', icon: 'chart', onPick: () => void report() },
    '-',
    begun && { label: 'Open the folder', icon: 'open', off: first ? undefined : 'Nothing is made yet', onPick: () => void openFolder() },
    { label: 'Copy the folder’s path', icon: 'copy', onPick: () => void copyFolder() },
    begun && { label: 'Download all files', icon: 'download', off: any ? undefined : 'Nothing is made yet', href: archiveHref(deptId, run) },
    begun && { label: 'Save as a recipe', icon: 'recipe', off: standing.kind === 'ready' ? undefined : 'When the work is finished', onPick: () => void recipe() },
    !archived && '-',
    // a run at work has its Stop in the bar; one that waits for your answer can be stopped too
    standing.kind === 'asks' && !archived && run === undefined && { label: 'Stop the work', icon: 'stop', onPick: () => setAsking('stop') },
    begun && !archived && run === undefined && { label: 'Start over', icon: 'redo', off: working ? BUSY : undefined, onPick: () => setAsking('over') },
    !archived && (away
      ? { label: 'Bring back from the archive', icon: 'archive', onPick: () => void sectionsStore.unarchiveTeam(deptId, `${name} is back.`) }
      : { label: 'Archive', sub: 'You can bring it back', icon: 'archive', off: working ? BUSY : undefined, onPick: () => void sectionsStore.archiveTeam(deptId, `${name} is in the archive.`) }),
    !archived && { label: 'Delete…', icon: 'trash', bad: true, off: working ? BUSY : undefined, onPick: () => setAsking('delete') },
  ]

  return (
    <>
      <Menu label={`${name} options`} width={280} items={items} trigger={(p) => <IconButton icon="more" label={`More for ${name}`} {...p} />} />
      {asking === 'stop' && <StopQuestion onClose={() => setAsking(null)} />}
      {asking === 'over' && <StartOver onClose={() => setAsking(null)} />}
      {asking === 'delete' && (
        <DeleteProject
          team={{ id: deptId, name }}
          onClose={() => setAsking(null)}
          onGone={() => {
            setAsking(null)
            if (at !== null || away) sectionsStore.move(deptId, null)
            teams.reload()
            reload()
            if (pathname.startsWith(teamRoute(''))) navigate('/')
          }}
        />
      )}
      {note && (
        <Toast text={note}>
          <Button small look="ghost" onClick={() => setNote('')}>
            Close
          </Button>
        </Toast>
      )}
    </>
  )
}
