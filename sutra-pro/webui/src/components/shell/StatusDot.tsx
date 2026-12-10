import type { ReactElement } from 'react'
import type { ProjectStatus } from '../../api/types'
import { TEAM_WORDS } from '../../api/orgTeams'
import type { TeamTone } from '../../api/orgTeams'

/** The one dot for the state of a team, drawn the same in the sidebar, the Agent Org cards and list, and the team page (the
 *  concept deck's dots, screens 02 to 09). api/orgTeams.ts `teamTone` is the one source of the tone; this file only draws it:
 *
 *    needs     amber, solid          waiting for your answer
 *    making    a ring that spins     being made now (a still ring when the person asks for reduced motion, and when the team has nothing active: `still`)
 *    done      green, solid          finished
 *    idle      a hollow ring         not started yet
 *    problem   red, solid            something broke (not in the deck: a team the deck never shows broken)
 *
 *  The class names are the tone's own (shell.css `.dot.needs` ...), so a style and a test read what the dot means. */
const TONE_CLASS: Record<TeamTone, string> = {
  needs: 'needs',
  making: 'making',
  problem: 'problem',
  done: 'done',
  idle: 'idle',
}

/** The plan statuses (api/live.ts mapStatus) the sidebar's plans group draws with `status`: a plan runs, asks, or rests. */
const STATUS_TONE: Record<ProjectStatus, TeamTone> = {
  running: 'making',
  attention: 'needs',
  idle: 'idle',
}
const STATUS_LABEL: Record<ProjectStatus, string> = {
  running: 'Running',
  attention: 'Needs you',
  idle: 'Idle',
}

/** What each dot means, appended to the dot's tooltip so nobody has to guess (a screen reader gets the state in the label). */
export const DOT_LEGEND = 'Amber: needs you. Green: done. Spinning ring: being made. Hollow ring: not started. Red: something broke.'

export type StatusDotProps = (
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
) & {
  /** The smaller dot of a function agent on a card (the card's own text says the state, so it is hidden from a screen reader). */
  small?: boolean
  /** A team being made whose run has nothing active (D611, D621: its words say Waiting): the ring stands still, it does not spin. */
  still?: boolean
  /** The words beside the dot already say the state: no label, no tooltip, hidden from a screen reader. */
  decorative?: boolean
}

export function StatusDot(props: StatusDotProps): ReactElement {
  const [tone, word] = 'tone' in props ? [props.tone, props.word ?? TEAM_WORDS[props.tone]] : [STATUS_TONE[props.status], STATUS_LABEL[props.status]]
  const cls = `dot ${TONE_CLASS[tone]}${props.small ? ' small' : ''}${props.still ? ' still' : ''}`
  if (props.decorative) return <span className={cls} aria-hidden="true" />
  return <span className={cls} role="img" aria-label={word} title={`${word}. ${DOT_LEGEND}`} />
}
