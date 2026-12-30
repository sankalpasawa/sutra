import { useMemo, useState } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { Chip } from '../../components/ui/Chip'
import { Icon } from '../../components/ui/Icon'
import type { IconName } from '../../components/ui/Icon'
import { Mark } from '../../components/ui/Mark'
import { Popover } from '../../components/ui/Popover'
import { FindBox } from '../../components/ui/controls'
import { teamState } from '../../components/shell/teamState'
import { findWords, nameMatches } from '../../api/sections'
import type { TeamRow } from '../../api/orgTeams'
import type { ProjectRow } from '../../components/shell/projectRows'
import { RECENT_KEY, readIds } from '../../lib/recent'

/** How many projects stand under "Lately", and how many a search shows. */
const LATELY = 4
const FOUND = 8

/** Up and down walk the items of the menu, from the search box on. */
function walk(e: KeyboardEvent<HTMLDivElement>): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  e.preventDefault()
  const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input, .k-mi'))
  all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
}

/** Which project a request is for: a new one that is named from it, or one of the owner's. One of several teams (`plans`) has a chat of its own: it opens. */
export function ProjectPick({ teams, plans = [], pick, onPick, onName }: { teams: ReadonlyArray<TeamRow>; plans?: ReadonlyArray<ProjectRow>; pick: string; onPick: (id: string) => void; onName: () => void }): ReactElement {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const words = findWords(query)
  const lately = useMemo(() => {
    const ids = readIds(RECENT_KEY)
    const opened = ids.flatMap((id) => teams.filter((t) => t.id === id))
    return [...opened, ...teams.filter((t) => !ids.includes(t.id)).reverse()].slice(0, LATELY)
  }, [teams])
  const found = words.length ? teams.filter((t) => nameMatches(t.name, words)) : lately
  const shown = found.slice(0, FOUND)
  const several = words.length ? plans.filter((p) => nameMatches(p.name, words)) : []
  const count = teams.length + plans.length
  const name = teams.find((t) => t.id === pick)?.name ?? 'New project'

  const act = (icon: IconName, label: string, sub: string, on: boolean | undefined, go: () => void): ReactElement => (
    <button type="button" role={on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={on} className={`k-mi${on ? ' on' : ''}`} onClick={go}>
      <Icon name={icon} size={16} />
      <span className="k-gr">
        {label}
        {sub && <small>{sub}</small>}
      </span>
      {on && <Icon name="check" size={16} />}
    </button>
  )
  return (
    <Popover label="Which project" role="menu" width={320} align="start" onKeyDown={walk} trigger={(p) => <Chip icon="folder" {...p} onClick={() => (setQuery(''), p.onClick())}>{name}</Chip>}>
      {(close) => {
        const take = (id: string): void => {
          close(true)
          onPick(id)
        }
        /** Enter in the search box takes the first one that is found; it is the marked one. */
        const first = (e: KeyboardEvent<HTMLInputElement>): void => {
          if (e.key !== 'Enter' || words.length === 0) return
          e.preventDefault()
          if (shown[0]) take(shown[0].id)
          else if (several[0]) navigate(several[0].to)
        }
        return (
          <div className="k-mn-in">
            <div className="pp-find">
              <FindBox label="Find a project" value={query} onChange={setQuery} onKeyDown={first} />
            </div>
            {words.length === 0 && (
              <>
                {act('plus', 'New project', 'It gets its name from your request. You can change it.', pick === '', () => take(''))}
                {act('folder', 'Name it, or use a folder you have…', '', undefined, onName)}
                {shown.length > 0 && <hr />}
              </>
            )}
            {shown.length + several.length > 0 && <div className="k-grp">{words.length ? 'Your projects' : 'Lately'}</div>}
            {shown.map((t, i) => (
              <button key={t.id} type="button" role="menuitemradio" aria-checked={t.id === pick} className={`k-mi${t.id === pick ? ' on' : ''}${words.length && i === 0 ? ' pp-first' : ''}`} onClick={() => take(t.id)}>
                <Mark state={teamState(t)} size={14} label={t.word} />
                <span className="k-gr k-ell">{t.name}</span>
                {t.id === pick && <Icon name="check" size={16} />}
              </button>
            ))}
            {several.map((p, i) => (
              <button key={p.id} type="button" role="menuitem" className={`k-mi${shown.length === 0 && i === 0 ? ' pp-first' : ''}`} onClick={() => navigate(p.to)}>
                <Mark state={p.state} size={14} label={p.word} />
                <span className="k-gr">
                  {p.name}
                  <small>It has several teams: say it in the chat on its page.</small>
                </span>
              </button>
            ))}
            {words.length > 0 && shown.length + several.length === 0 && <p className="sb-note">No project has this in its name.</p>}
            {found.length > shown.length && <p className="sb-note">{found.length - shown.length} more: type one more word.</p>}
            {count > shown.length && words.length === 0 && (
              <>
                <hr />
                {act('work', `All ${count} projects`, '', undefined, () => navigate('/work'))}
              </>
            )}
          </div>
        )
      }}
    </Popover>
  )
}
