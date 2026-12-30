import { useState } from 'react'
import type { ReactElement } from 'react'
import { errorWords } from '../../api/client'
import { continueProject, pauseProject, stopProject } from '../../api/project'
import { Button, LinkButton } from '../../components/ui/Button'
import { Confirm } from '../../components/ui/Dialog'
import type { IconName } from '../../components/ui/Icon'
import { StateBadge } from '../../components/ui/Mark'
import { TopBar } from '../../components/ui/Page'
import { Note } from '../../components/ui/Toast'
import { Tabs } from '../../components/ui/controls'
import { teamRoute } from '../../lib/routes'
import { useGate } from '../../hooks/useGate'
import type { RunTab } from '../team/RunContext'
import { several } from '../../lib/words'
import { useProject } from './ProjectContext'
import { ProjectMenu } from './ProjectMenu'
import { isHeld } from './projectAsks'
import { leftOpen } from './projectStanding'
import { FINAL } from '../../lib/projectText'

const TABS: ReadonlyArray<{ key: RunTab; label: string; icon: IconName }> = [
  { key: 'map', label: 'Map', icon: 'map' },
  { key: 'page', label: 'Page', icon: 'globe' },
  { key: 'plan', label: 'Plan', icon: 'list' },
  { key: 'files', label: 'Files', icon: 'folder' },
]

/** The bar over a project of several teams: where you are, how it stands, its views, and what holds, stops and starts it. */
export function ProjectBar({ hasPage }: { hasPage: boolean }): ReactElement {
  const { name, snapshot, whole: { standing, view, go } } = useProject()
  return (
    <TopBar
      crumbs={[{ label: 'All projects', to: '/work' }]}
      title={name}
      badge={<StateBadge state={standing.badge}>{snapshot.project.status === 'done_with_open_items' ? <span className="k-ask">{standing.word}</span> : standing.word}</StateBadge>}
      tabs={<Tabs label="What the middle shows" items={TABS.filter((t) => t.key !== 'page' || hasPage)} on={view.tab} onPick={(tab) => go({ tab })} />}
      actions={
        <div className="pj-acts">
          <Actions hasPage={hasPage} />
          <ProjectMenu />
        </div>
      }
    />
  )
}

/** Pause and Stop while it is not over, Go on when it is held by you or a team did not finish. A project that is held by a question goes on with the answer. What
 *  a finished team left open is new work for that team: the way leads to it. */
function Actions({ hasPage }: { hasPage: boolean }): ReactElement | null {
  const { id, snapshot, steps, names, teams, whole: { archived, view, go }, reload } = useProject(), { status, paused } = snapshot.project
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  const [asking, setAsking] = useState(false)
  const { pass, gate } = useGate()
  if (archived) return null

  async function press(act: () => Promise<unknown>): Promise<void> {
    setBusy(true)
    setRefused('')
    try {
      await act()
      setAsking(false)
      reload()
    } catch (err) {
      setRefused(errorWords(err))
    } finally {
      setBusy(false)
    }
  }
  const says = <Note text={asking ? '' : refused} role="alert" onClose={() => setRefused('')} />

  if (status === 'done')
    return hasPage && view.tab !== 'page' ? (
      <Button icon="open" onClick={() => go({ tab: 'page' })}>
        Open it
      </Button>
    ) : null
  if (FINAL.includes(status) && !steps.some((n) => n.role === 'worker' && n.task_id && (n.state === 'failed' || n.state === 'cancelled'))) {
    const [first, ...more] = leftOpen(steps, teams)
    if (!first?.dept_id) return null
    return more.length === 0 ? (
      <LinkButton icon="open" to={teamRoute(first.dept_id)} title="Write there what is still to be done. Everything that is built stays.">
        Open {names.get(first.id)}
      </LinkButton>
    ) : view.tab !== 'plan' ? (
      <Button icon="list" onClick={() => go({ tab: 'plan' })} title="More than one team left something open. The plan leads to the page of each.">
        See what is open
      </Button>
    ) : null
  }
  if (FINAL.includes(status))
    return (
      <>
        {says}
        <Button look="primary" icon="play" disabled={busy} onClick={() => void press(async () => (await pass()) && continueProject(id))} title="Each team that did not finish goes on from where it stopped. What is built stays.">
          Go on
        </Button>
        {gate}
      </>
    )
  return (
    <>
      {says}
      {isHeld(snapshot) ? null : paused ? (
        <Button look="primary" icon="play" disabled={busy} onClick={() => void press(() => pauseProject(id, true))}>
          Go on
        </Button>
      ) : (
        <Button look="ghost" icon="pause" disabled={busy} onClick={() => void press(() => pauseProject(id, false))} title="The teams at work finish what they have in hand. No other team begins.">
          Pause
        </Button>
      )}
      <Button look="ghost" icon="stop" disabled={busy} onClick={() => { setRefused(''); setAsking(true) }} title="Stops every team">
        Stop
      </Button>
      {asking && <StopAll busy={busy} error={refused} onYes={() => void press(() => stopProject(id))} onClose={() => { setAsking(false); setRefused('') }} />}
    </>
  )
}

const WORDS = ['', '', 'both', 'all three', 'all four', 'all five', 'all six', 'all seven', 'all eight', 'all nine']

function StopAll({ busy, error, onYes, onClose }: { busy: boolean; error: string; onYes: () => void; onClose: () => void }): ReactElement {
  const { steps, whole: { state, nest } } = useProject()
  const teams = steps.filter((n) => n.role !== 'reviewer').length, crew = state.live.filter((l) => /W-/.test(l.key)).length, built = nest?.root.done ?? 0
  const text = [
    crew > 1 ? `The ${several(crew, 'builder')} stop where they are.` : crew === 1 ? 'The builder stops where it is.' : 'Nothing starts any more.',
    built > 0 ? `The ${several(built, 'workflow')} that ${built === 1 ? 'is' : 'are'} built ${built === 1 ? 'stays' : 'stay'}.` : '',
    teams > 1 ? 'To stop only one team, use its button in the plan.' : 'You can go on from here at any time.',
  ]
  return (
    <Confirm
      title={teams > 1 ? `Stop ${WORDS[teams] ?? `all ${teams}`} teams?` : 'Stop the work?'}
      text={text.filter(Boolean).join(' ')}
      yes="Stop"
      no={teams > 1 ? 'Let them go on' : 'Let it go on'}
      busy={busy}
      error={error}
      onYes={onYes}
      onClose={onClose}
    />
  )
}
