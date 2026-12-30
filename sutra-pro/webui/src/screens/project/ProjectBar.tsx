import { useState } from 'react'
import type { ReactElement } from 'react'
import { continueProject, pauseProject, stopProject } from '../../api/project'
import { Button } from '../../components/ui/Button'
import { Confirm } from '../../components/ui/Dialog'
import type { IconName } from '../../components/ui/Icon'
import { StateBadge } from '../../components/ui/Mark'
import { TopBar } from '../../components/ui/Page'
import { Tabs } from '../../components/ui/controls'
import { errorWords } from '../../hooks/useNeedsAnswers'
import { useGate } from '../start/useGate'
import type { RunTab } from '../team/RunContext'
import { several } from '../team/side/words'
import { useProject } from './ProjectContext'
import { ProjectMenu } from './ProjectMenu'
import { isHeld } from './projectAsks'
import { FINAL } from './projectText'

const TABS: ReadonlyArray<{ key: RunTab; label: string; icon: IconName }> = [
  { key: 'map', label: 'Map', icon: 'tree' },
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

/** Pause and Stop while it is not over, Go on when it is held by you or broke off. A project that is held by a question goes on with the answer. */
function Actions({ hasPage }: { hasPage: boolean }): ReactElement | null {
  const { id, snapshot, whole: { archived, view, go }, reload } = useProject(), { status, paused } = snapshot.project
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
  const says = refused && !asking && (
    <span role="alert" className="k-t13 k-bad k-ell" title={refused}>
      {refused}
    </span>
  )

  if (status === 'done')
    return hasPage && view.tab !== 'page' ? (
      <Button icon="open" onClick={() => go({ tab: 'page' })}>
        Open it
      </Button>
    ) : null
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
