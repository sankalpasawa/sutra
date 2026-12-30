import { useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { showArtifactInFolder } from '../../api/catalog'
import { saveAsRecipe } from '../../api/recipes'
import { taskOfRun } from '../../api/runPanels'
import { archiveHref, copyText, fetchFolderPath } from '../../api/teamExports'
import { Button, IconButton } from '../../components/ui/Button'
import { Menu } from '../../components/ui/Menu'
import type { MenuEntry } from '../../components/ui/Menu'
import { Toast } from '../../components/ui/Toast'
import type { IconName } from '../../components/ui/Icon'
import { knowsRoute, reportRoute, teamRoute } from '../../lib/routes'
import { flowsIn } from '../team/map/nest'
import { useProject } from './ProjectContext'
import { ProjectOver } from './ProjectOver'
import { FINAL } from './projectText'

/** The "…" of the bar: everything else that can be done with the project. What belongs to one team (what it knows, its folder, its files) asks which one. */
export function ProjectMenu(): ReactElement {
  const { id, name, snapshot, steps, names, teams, runOf, whole: { archived, go } } = useProject()
  const navigate = useNavigate()
  const [over, setOver] = useState(false)
  const [note, setNote] = useState('')
  const own = steps.filter((n) => n.dept_id && n.role !== 'reviewer').map((n) => ({ step: n.id, dept: n.dept_id as string, name: names.get(n.id) as string }))
  const begun = own.filter((t) => teams.get(t.step)?.state)
  const ended = FINAL.includes(snapshot.project.status)

  // the folder is opened at a file of the run: a result, or while there is none, what a workflow has written
  const made = ({ step }: { step: string }): string => {
    const run = runOf(step), result = run?.made?.deliverables[0]
    return result?.file || result?.name || (run?.nest ? flowsIn(run.nest.root).flatMap((n) => n.flow?.files ?? [])[0]?.path : '') || ''
  }
  const ofRun = (step: string): string => runOf(step)?.run ?? teams.get(step)?.state?.runId ?? ''

  async function openFolder(step: string, dept: string): Promise<void> {
    const answer = await showArtifactInFolder(dept, made({ step }), ofRun(step))
    if (!answer.ok) setNote(answer.error || 'The folder could not be opened.')
  }
  const report = (step: string, dept: string): Promise<void> => taskOfRun(dept, ofRun(step)).then((task) => navigate(reportRoute(task)), () => navigate(reportRoute()))
  async function copyFolder(dept: string): Promise<void> {
    try {
      const path = await fetchFolderPath(dept)
      if (!path) return setNote('This team has no folder yet.')
      setNote((await copyText(path)) ? `Copied ${path}` : `It could not be copied. The folder is ${path}`)
    } catch {
      setNote('The folder could not be read. Try again.')
    }
  }
  async function recipe(): Promise<void> {
    try {
      navigate('/recipes', { state: { recipeDraft: await saveAsRecipe(id), recipeDraftFrom: name } })
    } catch {
      setNote('The recipe could not be made. Try again.')
    }
  }
  /** One entry with a list of the teams in it. */
  const each = (label: string, icon: IconName, of: typeof own, item: (t: (typeof own)[number]) => { to: string } | { href: string } | { onPick: () => void }, sub?: string, none = 'No team has begun yet'): MenuEntry => ({
    label, icon, sub, off: of.length ? undefined : none, itemsLabel: label, items: of.map((t) => ({ label: t.name, ...item(t) })),
  })

  const items: Array<MenuEntry | false> = [
    each('What the teams know', 'note', own, (t) => ({ to: knowsRoute(t.dept, id) }), 'Your files, rules and what they remember'),
    each('The page of a team', 'users', own, (t) => ({ to: teamRoute(t.dept) })),
    { label: 'Earlier versions and runs', icon: 'history', off: begun.length ? undefined : 'No team has begun yet', onPick: () => go({ side: 'earlier', of: '' }) },
    { label: 'All activity', icon: 'pulse', onPick: () => go({ side: 'activity', of: '' }) },
    each('Run report', 'chart', begun, (t) => ({ onPick: () => void report(t.step, t.dept) }), 'Time, money and faults'),
    '-',
    each('Open the folder', 'open', begun.filter(made), (t) => ({ onPick: () => void openFolder(t.step, t.dept) }), undefined, 'Nothing is made yet'),
    each('Copy the path of a folder', 'copy', own, (t) => ({ onPick: () => void copyFolder(t.dept) })),
    each('Download all files', 'download', begun, (t) => ({ href: archiveHref(t.dept, teams.get(t.step)?.run) })),
    { label: 'Save as a recipe', icon: 'recipe', off: ended ? undefined : 'When the work is finished', onPick: () => void recipe() },
    !archived && '-',
    !archived && { label: 'Start over', icon: 'redo', off: ended ? undefined : 'It is at work. Stop it first.', onPick: () => setOver(true) },
  ]
  return (
    <>
      <Menu label={`${name} options`} width={280} items={items} trigger={(p) => <IconButton icon="more" label={`More for ${name}`} {...p} />} />
      {over && <ProjectOver snapshot={snapshot} onClose={() => setOver(false)} />}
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
