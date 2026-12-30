import { useState } from 'react'
import type { ReactElement } from 'react'
import { fileFrameSrc } from '../../../api/teamResult'
import { Button, LinkButton } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import type { IconName } from '../../../components/ui/Icon'
import { StateBadge } from '../../../components/ui/Mark'
import { TopBar } from '../../../components/ui/Page'
import { Note } from '../../../components/ui/Toast'
import { Tabs } from '../../../components/ui/controls'
import { useProjects } from '../../../hooks/useProjects'
import { projectRoute, teamRoute } from '../../../lib/routes'
import { useRun } from '../RunContext'
import type { RunTab } from '../RunContext'
import { isPlanned } from '../map/nest'
import { takenAlong } from '../phase'
import { pageAmong, resultsOf } from '../files/fileTree'
import { RenameProject } from '../side/RenameProject'
import { RunMenu } from '../side/RunMenu'
import { StopRun } from '../side/StopRun'
import { useGoOn } from './useGoOn'
import { useWide } from './useWide'

const TABS: Record<RunTab, { label: string; icon: IconName }> = {
  result: { label: 'Result', icon: 'box' },
  map: { label: 'Map', icon: 'map' },
  page: { label: 'Page', icon: 'globe' },
  plan: { label: 'Plan', icon: 'list' },
  files: { label: 'Files', icon: 'folder' },
}

/** The one thing to do with the run as it stands: stop it, let it go on, open what it made, or leave an earlier run. */
function MainAction(): ReactElement | null {
  const { deptId, run, state, chat, nest, standing, view, archived, made, go } = useRun()
  const on = useGoOn(), wide = useWide(), planned = isPlanned(nest) || standing.kind === 'ready'
  if (run)
    return (
      <LinkButton to={teamRoute(deptId)} icon="back" className="run-past">
        Back to now
      </LinkButton>
    )
  if (standing.kind === 'working') return archived ? null : <StopRun />
  // a run that is done can have left something open, and goes on for that
  const goOn = (look: 'primary' | 'outline'): ReactElement | false =>
    on.can && (
      <>
        <Note text={on.refused} role="alert" onClose={on.clear} />
        <Button look={look} icon="play" disabled={on.busy} onClick={on.start} title={planned ? 'From where it stopped. What is built stays.' : `The plan was not finished. It is made again, from ${takenAlong(chat)}.`}>
          {planned ? 'Go on' : 'Plan again'}
        </Button>
        {on.gate}
      </>
    )
  if (standing.kind === 'ready') {
    const page = pageAmong(resultsOf(made?.deliverables ?? [], state.docsetFiles))
    // on the result its own buttons stand beside it
    const open = view.tab === 'result' ? null : page ? (
      <a className="btn primary" href={fileFrameSrc(deptId, page.file)} target="_blank" rel="noopener noreferrer">
        <Icon name="open" size={14} />
        Open it
      </a>
    ) : (
      <Button look="primary" icon="open" onClick={() => go({ tab: 'result' })}>
        Open it
      </Button>
    )
    return (
      <>
        {goOn('outline')}
        {open}
      </>
    )
  }
  if (standing.kind === 'asks')
    // the question stands in the chat; in a small window that is not open by itself, and this leads to it
    return wide || archived || view.side === 'chat' ? null : (
      <Button look="primary" onClick={() => go({ side: 'chat', of: '' })}>
        Answer
      </Button>
    )
  if (on.project)
    return (
      <LinkButton look="primary" icon="play" to={projectRoute(on.project)} title="It stopped as a part of that project, and goes on from there.">
        Go on in its project
      </LinkButton>
    )
  if (standing.kind === 'signed-out') return null // it has its own two steps (StopNote)
  return goOn('primary') || null
}

/** The bar over a run: where you are, how it stands, its views, and the one thing to do. `off`: nothing has run, so there is nothing to look at yet. */
export function RunBar({ tabs, off }: { tabs: readonly RunTab[]; off?: boolean }): ReactElement {
  const { name, dept, run, standing, view, nest, go } = useRun()
  const all = useProjects().rows, project = run ? '' : dept.project_id
  // while the first workflow is still to be planned the other views have nothing to show
  const early = standing.kind === 'working' && nest !== null && nest.root.kids.length === 0 && view.tab === 'map'
  const why = (key: RunTab): string => (off ? 'Nothing has run here yet' : early && key !== 'map' ? 'The plan is still to be made' : '')
  const [naming, setNaming] = useState(false)
  return (
    <TopBar
      crumbs={[project ? { label: all.find((p) => p.id === project)?.name ?? 'Its project', to: projectRoute(project) } : { label: 'All projects', to: '/work' }]}
      title={naming ? <RenameProject onDone={() => setNaming(false)} /> : name}
      badge={<StateBadge state={standing.badge}>{standing.word}</StateBadge>}
      tabs={<Tabs label="What the middle shows" items={tabs.map((key) => ({ key, ...TABS[key], ...(why(key) ? { off: why(key) } : {}) }))} on={off ? null : view.tab} onPick={(tab) => go({ tab })} />}
      actions={
        <>
          <MainAction />
          <RunMenu onRename={() => setNaming(true)} />
        </>
      }
    />
  )
}
