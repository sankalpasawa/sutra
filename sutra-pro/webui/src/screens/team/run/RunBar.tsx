import { useState } from 'react'
import type { ReactElement } from 'react'
import { fileFrameSrc } from '../../../api/teamResult'
import { Button, LinkButton } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import type { IconName } from '../../../components/ui/Icon'
import { StateBadge } from '../../../components/ui/Mark'
import { TopBar } from '../../../components/ui/Page'
import { Tabs } from '../../../components/ui/controls'
import { teamRoute } from '../../../lib/routes'
import { useRun } from '../RunContext'
import type { RunTab } from '../RunContext'
import { pageAmong, resultsOf } from '../files/fileTree'
import { RenameProject } from '../side/RenameProject'
import { RunMenu } from '../side/RunMenu'
import { StopRun } from '../side/StopRun'
import { useGoOn } from './useGoOn'

const TABS: Record<RunTab, { label: string; icon: IconName }> = {
  result: { label: 'Result', icon: 'box' },
  map: { label: 'Map', icon: 'tree' },
  page: { label: 'Page', icon: 'globe' },
  plan: { label: 'Plan', icon: 'list' },
  files: { label: 'Files', icon: 'folder' },
}

/** The one thing to do with the run as it stands: stop it, let it go on, open what it made, or leave an earlier run. */
function MainAction(): ReactElement | null {
  const { deptId, run, state, standing, view, archived, made, go } = useRun()
  const on = useGoOn()
  if (run)
    return (
      <LinkButton to={teamRoute(deptId)} icon="back">
        Back to now
      </LinkButton>
    )
  if (standing.kind === 'working') return archived ? null : <StopRun />
  // a run that is done can have left something open, and goes on for that
  const goOn = (look: 'primary' | 'outline'): ReactElement | false =>
    on.can && (
      <>
        {on.refused && (
          <span role="alert" className="k-t13 k-bad k-ell">
            {on.refused}
          </span>
        )}
        <Button look={look} icon="play" disabled={on.busy} onClick={on.start} title="From where it stopped. What is built stays.">
          Go on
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
  if (standing.kind === 'asks' || standing.kind === 'signed-out') return null // a sign-out has its own two steps (StopNote)
  return goOn('primary') || null
}

/** The bar over a run: where you are, how it stands, its views, and the one thing to do. `off`: nothing has run, so there is nothing to look at yet. */
export function RunBar({ tabs, off }: { tabs: readonly RunTab[]; off?: boolean }): ReactElement {
  const { name, standing, view, nest, go } = useRun()
  // while the first workflow is still to be planned the other views have nothing to show
  const early = standing.kind === 'working' && nest !== null && nest.root.kids.length === 0 && view.tab === 'map'
  const why = (key: RunTab): string => (off ? 'Nothing has run here yet' : early && key !== 'map' ? 'The plan is still to be made' : '')
  const [naming, setNaming] = useState(false)
  return (
    <TopBar
      crumbs={[{ label: 'All projects', to: '/work' }]}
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
