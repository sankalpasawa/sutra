import type { ReactElement } from 'react'
import type { ProjectStatus } from '../../api/types'
import { TEAM_WORDS } from '../../api/orgTeams'
import type { TeamTone } from '../../api/orgTeams'

/** A team's tone -> its dot class (shell.css .dot.*). Every list that shows a team's state draws the same dot, and
 *  api/orgTeams.ts teamTone is the one source of the tone. */
const TONE_CLASS: Record<TeamTone, string> = {
  needs: 'warn',
  making: 'ok',
  problem: 'bad',
  done: 'done',
  idle: 'idle',
}

/** The plan statuses (api/live.ts mapStatus) the sidebar's plans group draws with `status` (SidebarProjects.tsx). */
const STATUS_CLASS: Record<ProjectStatus, string> = {
  running: 'ok',
  attention: 'warn',
  idle: 'idle',
}
const STATUS_LABEL: Record<ProjectStatus, string> = {
  running: 'Running',
  attention: 'Needs you',
  idle: 'Idle',
}

export type StatusDotProps =
  | {
      /** A team's tone (TeamRow.tone). */
      tone: TeamTone
      /** What the dot says, for the tooltip and the screen reader; the tone's own words by default (TeamRow.word). */
      word?: string
    }
  | {
      /** A plan's status: the dot of a plan in the sidebar's plans group (a team's dot takes `tone`). */
      status: ProjectStatus
    }

export function StatusDot(props: StatusDotProps): ReactElement {
  const [cls, word] =
    'tone' in props ? [TONE_CLASS[props.tone], props.word ?? TEAM_WORDS[props.tone]] : [STATUS_CLASS[props.status], STATUS_LABEL[props.status]]
  return <span className={`dot ${cls}`} role="img" aria-label={word} title={word} />
}
