import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { FindBox, Seg } from '../../components/ui/controls'
import { Icon } from '../../components/ui/Icon'
import { GroupHead, Row, Table } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { Nothing } from '../../components/ui/States'
import { moneyCell } from '../../lib/money'
import { MONTHS } from '../../lib/when'
import { FIND, FoundChats, TeamName } from './OrgCard'
import { isAtWork, isStopped, lastUsed, needsYou, noPurpose } from './teams'
import type { OrgGroup, OrgTeam } from './teams'
import { foundIn } from './useOrgFind'
import type { OrgFind } from './useOrgFind'

export type Show = 'all' | 'work' | 'you' | 'stop' | 'away'
const PICK: Record<Show, (t: OrgTeam) => boolean> = { all: () => true, work: isAtWork, you: needsYou, stop: isStopped, away: (t) => t.archived }

/** Which teams the list shows, and the box that finds one among them. */
export function ListTools({ teams, show, onShow, find }: { teams: readonly OrgTeam[]; show: Show; onShow: (show: Show) => void; find: OrgFind }): ReactElement {
  const here = teams.filter((t) => !t.archived), away = teams.length - here.length
  const pick = (value: Show, label: string, n: number): { value: Show; label: string } => ({ value, label: `${label} ${n}` })
  const some = (show: Show): number => here.filter(PICK[show]).length
  return (
    <>
      <Seg small label="Which teams" value={show} onChange={onShow} options={[pick('all', 'All', here.length), pick('work', 'At work', some('work')), pick('you', 'Needs you', some('you')), pick('stop', 'Stopped', some('stop')), ...(away || show === 'away' ? [pick('away', 'Archived', away)] : [])]} />
      <span className="k-gr" />
      <FindBox label={FIND} value={find.query} onChange={find.setQuery} />
    </>
  )
}

type Key = 'name' | 'state' | 'used' | 'cost'
interface Sort {
  key: Key
  down: boolean
}
const STATES = ['ask', 'bad', 'live', 'wait', 'stop', 'next', 'done']

function sorted(teams: OrgTeam[], { key, down }: Sort, costs: ReadonlyMap<string, number> | null): OrgTeam[] {
  const by: Record<Key, (a: OrgTeam, b: OrgTeam) => number> = {
    name: (a, b) => a.name.localeCompare(b.name),
    state: (a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state),
    used: (a, b) => (b.standing?.lastAt ?? '').localeCompare(a.standing?.lastAt ?? ''),
    cost: (a, b) => (costs?.get(b.id) ?? 0) - (costs?.get(a.id) ?? 0),
  }
  const out = [...teams].sort((a, b) => by[key](a, b) || a.name.localeCompare(b.name))
  return down ? out.reverse() : out
}

export interface OrgListProps {
  teams: readonly OrgTeam[]
  groups: readonly OrgGroup[]
  costs: ReadonlyMap<string, number> | null
  show: Show
  find: OrgFind
  picked: string
  onOpen: (id: string) => void
  /** Opens a team with the box for its purpose. */
  onPurpose: (id: string) => void
}

/** Every team in a table, in the same groups as the circles, the newest first except in a section of yours. Sorted by a column they stand in one list; a third press brings the groups back. */
export function OrgList({ teams, groups, costs, show, find, picked, onOpen, onPurpose }: OrgListProps): ReactElement {
  const [sort, setSort] = useState<Sort | null>(null), now = new Date()
  const bands = useMemo(() => {
    const all = show === 'away' ? [{ id: 'away', name: 'Archived', teams: teams.filter(PICK.away).reverse() }] : groups.map((g) => ({ ...g, teams: g.own ? g.teams.filter(PICK[show]) : g.teams.filter(PICK[show]).reverse() }))
    const found = foundIn(all, show === 'away' && find.hits ? new Map(all[0]!.teams.filter((t) => t.name.toLowerCase().includes(find.query.trim().toLowerCase())).map((t) => [t.id, ''])) : find.hits).filter((g) => g.teams.length)
    return sort ? [{ id: 'sorted', name: '', teams: sorted(found.flatMap((g) => g.teams), sort, costs) }] : found
  }, [teams, groups, show, find, sort, costs])

  const turn = (key: Key): void => setSort((s) => (s?.key !== key ? { key, down: false } : s.down ? null : { key, down: true }))
  const head = (key: Key, name: string): ReactElement => (
    <button type="button" className="org-sort" aria-pressed={sort?.key === key} title={`Sort by ${name.toLowerCase()}`} onClick={() => turn(key)}>
      {name}
      {sort?.key === key && <Icon name={sort.down ? 'up' : 'down'} size={12} />}
    </button>
  )
  const without = show === 'away' || find.hits ? null : noPurpose(teams)
  const month = MONTHS[now.getMonth()]!.slice(0, 3)
  const cols = [
    { name: head('name', 'Team'), width: 'minmax(130px, 220px)' },
    { name: 'What it is for', width: 'minmax(120px, 1fr)' },
    { name: head('state', 'State'), width: 'minmax(110px, 140px)' },
    { name: head('used', 'Last used'), width: 'minmax(86px, 110px)' },
    { name: head('cost', `Cost, ${month}`), width: '88px', right: true },
  ]
  if (bands.length === 0 && find.chats.length === 0)
    return <Nothing title={find.hits ? 'No team like that' : show === 'away' ? 'Nothing is archived' : 'No team is in this state now'} text={find.hits ? 'No name, purpose, work or chat has these words.' : undefined} />
  return (
    <div className="org-list">
      {without && (
        <p className="k-row k-t13 k-m org-without">
          <span>{without.says}. A team that says what it is for can be found.</span>
          <button type="button" className="k-lk blue" onClick={() => onPurpose(without.first)}>
            Write one
          </button>
        </p>
      )}
      <Table label="Every team" cols={cols}>
        {bands.flatMap((g) => [
          ...(g.name ? [<div key={g.id || 'none'} role="row" className="org-band"><div role="cell"><GroupHead n={g.teams.length}>{g.name}</GroupHead></div></div>] : []),
          ...g.teams.map((t) => {
            const why = find.hits?.get(t.id)
            return (
              <Row
                key={t.id}
                on={t.id === picked}
                onOpen={() => onOpen(t.id)}
                cells={[
                  <span key="n" className="k-row org-name">
                    <Mark state={t.state} size={16} />
                    <TeamName t={t} strong />
                  </span>,
                  <span key="p" className={`k-ell${t.purpose && !why ? ' k-f2' : ' k-m'}`} style={{ display: 'block' }} title={t.purpose || undefined}>{why || t.purpose}</span>,
                  <span key="s" className={`k-t13 ${t.state === 'ask' || t.open ? 'k-ask' : t.state === 'bad' ? 'k-bad' : 'k-m'}`}>{t.says}</span>,
                  <span key="u" className="k-t13 k-m">{lastUsed(t, now)}</span>,
                  <span key="c" className="k-m">{costs ? moneyCell(costs.get(t.id) ?? 0) : ''}</span>,
                ]}
              />
            )
          }),
        ])}
      </Table>
      <FoundChats find={find} />
    </div>
  )
}
