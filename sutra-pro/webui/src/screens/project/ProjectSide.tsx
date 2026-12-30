import type { ReactElement } from 'react'
import { SidePanel } from '../../components/ui/Page'
import { Nothing } from '../../components/ui/States'
import { isJob } from '../../lib/faces'
import { AgentPanel } from '../team/side/AgentPanel'
import { EarlierPanel } from '../team/side/EarlierPanel'
import { SideFrame } from '../team/side/RunSide'
import { WorkflowPanel } from '../team/side/WorkflowPanel'
import { ProjectActivity } from './ProjectActivity'
import { ProjectChat } from './ProjectChat'
import { OfTeam, useProject } from './ProjectContext'
import { TeamSelect } from './TeamSelect'
import { isActive, split, under } from './projectNest'

/** The right column of a project: its chat, what happened in all teams, or one thing of one team. */
export function ProjectSide(): ReactElement {
  const { steps, teams, whole: { view, go, state } } = useProject()
  const begun = steps.filter((n) => teams.get(n.id)?.state).map((n) => n.id)
  return (
    <SideFrame>
      {(close, ask) => {
        if (view.side === 'activity' || view.side === 'decisions') return <ProjectActivity onClose={close} />
        if (view.side === '' || view.side === 'chat') return <ProjectChat />
        const named = split(view.of), open = split(view.file).key, job = isJob(view.of) ? view.of : isJob(named.id) ? named.id : ''
        // without a team in the address it is the one where this function is at work, else the one whose file is open, else the one that is at work, else the last that began
        const at = (step: string): boolean => job !== '' && (teams.get(step)?.state?.live.some((l) => l.key === job) ?? false)
        const step = begun.includes(named.key) ? named.key : (begun.find(at) ?? begun.find((id) => id === open) ?? steps.find((n) => isActive(n) && begun.includes(n.id))?.id ?? begun[begun.length - 1] ?? '')
        const choose = <TeamSelect value={step} of={begun} onChange={(to) => go({ of: job ? under(to, job) : to })} />
        const none = (
          <SidePanel label="This team" title="This team" onClose={close}>
            <Nothing title="Nothing yet" text={state.status === 'running' ? 'It stands here as soon as the first team begins.' : 'No team has begun.'} />
          </SidePanel>
        )
        return (
          <OfTeam step={step} chooser={choose} empty={none}>
            {view.side === 'earlier' ? <EarlierPanel key={step} onClose={close} /> : view.side === 'workflow' ? <WorkflowPanel key={step} onClose={close} onAsk={ask} /> : <AgentPanel key={step} onClose={close} />}
          </OfTeam>
        )
      }}
    </SideFrame>
  )
}
