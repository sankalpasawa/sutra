import { useId, useRef } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { useArtifacts, useTeamRun } from '../../hooks/useTeamRun'
import { useTeamList } from '../../hooks/useTeamList'
import { PagePreview } from '../team/PagePreview'
import { isRunning } from '../team/phase'
import './project-page.css'

/** The page one team of the plan is building: the team page's own Page tab body (`PagePreview`: the sandboxed frame at laptop or phone width, how far each part
 *  of the team's plan is, the parts of the page), read the way the team page reads it (`GET /api/state`, `GET /api/artifacts`, the page's own source). It is the
 *  team's own run, live while the team works. The project page has no Asha chat or part drawer to open, so the asks and the clickable rows are not drawn. */
function TeamPagePreview({ dept }: { dept: string }): ReactElement {
  const { read } = useTeamRun(dept)
  const state = read.status === 'ready' ? read.state : null
  const artifacts = useArtifacts(dept, undefined, state ? `${state.total}|${state.status}|${state.versions}` : '')
  const live = state !== null && isRunning(state)
  return <PagePreview dept={dept} run={undefined} parts={state?.parts ?? []} list={artifacts.list} live={live} waiting={live} />
}

/** Which team's page, as a segmented choice: one button per team of the plan that made a page, the chosen one pressed. Arrow keys move between them. */
function TeamChoice({ teams, names, value, onChange }: { teams: readonly string[]; names: ReadonlyMap<string, string>; value: string; onChange: (dept: string) => void }): ReactElement {
  const label = useId()
  const group = useRef<HTMLDivElement>(null)
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = teams.indexOf(value)
    const to =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % teams.length
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i + teams.length - 1) % teams.length
      : -1
    if (to < 0) return
    e.preventDefault()
    onChange(teams[to])
    group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[to]?.focus()
  }
  return (
    <div className="ppt-choice">
      <span id={label} className="ppt-label">
        Page of
      </span>
      <div ref={group} className="ppt-teams" role="radiogroup" aria-labelledby={label} onKeyDown={onKey}>
        {teams.map((dept) => (
          <button
            key={dept}
            type="button"
            role="radio"
            aria-checked={dept === value}
            tabIndex={dept === value ? 0 : -1}
            className={`ppt-team${dept === value ? ' on' : ''}`}
            title={names.get(dept) ?? dept}
            onClick={() => onChange(dept)}
          >
            <span className="trunc">{names.get(dept) ?? dept}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** The project page's Page tab: the page of a team of the plan that made one. With more than one such team a small segmented choice says whose page it is
 *  (the first when the address names none, or names one that made no page); with one there is nothing to choose. `team` is the address's `?team=`. */
export function PageTab({ teams, team, onTeam }: { teams: readonly string[]; team: string | null; onTeam: (dept: string) => void }): ReactElement {
  const list = useTeamList()
  const names = new Map(list.teams.map((t) => [t.id, t.name] as [string, string]))
  const shown = team !== null && teams.includes(team) ? team : teams[0]
  return (
    <div className="ppt">
      {teams.length > 1 && <TeamChoice teams={teams} names={names} value={shown} onChange={onTeam} />}
      <TeamPagePreview key={shown} dept={shown} />
    </div>
  )
}
