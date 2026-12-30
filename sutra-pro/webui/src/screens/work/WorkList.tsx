import type { ReactElement } from 'react'
import type { WorkItem } from '../../api/work'
import { Mark } from '../../components/ui/Mark'
import { Pager } from '../../components/ui/Pager'
import { GroupHead, Row, Table } from '../../components/ui/lists'
import type { PagedList } from '../../hooks/usePagedList'
import { moneyCell } from '../../lib/money'
import { when } from '../../lib/when'
import { several } from '../../lib/words'
import { groupsOf, markOf, namesOf, tookOf, whenOf } from './words'

const COLS = [
  { name: 'What you asked for', width: 'minmax(0, 1fr)' },
  { name: 'Project', width: '168px' },
  { name: 'Tags', width: '176px' },
  { name: 'Took', width: '76px', right: true },
  { name: 'Cost', width: '64px', right: true },
  { name: 'When', width: '84px', right: true },
]
const BESIDE = [COLS[0]!, COLS[1]!, COLS[5]!]
const UNTAGGED = COLS.filter((c) => c.name !== 'Tags')

/** The list, by day. Beside an open item it keeps the name, the project and the time. */
export function WorkList({ items, pager, open, onOpen, onTag }: { items: readonly WorkItem[]; pager: PagedList; open: string; onOpen: (key: string) => void; onTag: (tag: string) => void }): ReactElement {
  const narrow = open !== ''
  const names = namesOf(items)
  const tagged = items.some((i) => i.tags.length > 0) // a column that is empty from top to bottom only cuts the names
  return (
    <>
      <div className={`wk${narrow ? ' beside' : ''}${tagged ? '' : ' untagged'}`}>
        <Table label="Your work" cols={narrow ? BESIDE : tagged ? COLS : UNTAGGED}>
          {groupsOf(items, { before: pager.page > 1, after: pager.page < pager.pages }).map((g) => (
            <div role="rowgroup" aria-label={g.name} key={g.name}>
              <GroupHead n={g.n ?? undefined}>{g.name}</GroupHead>
              {g.items.map((item) => (
                <Row key={item.key} on={item.key === open} onOpen={() => onOpen(item.key)} cells={cellsOf(item, names.get(item.key)!, narrow, tagged, onTag)} />
              ))}
            </div>
          ))}
        </Table>
      </div>
      <Pager list={pager} label="Work" />
    </>
  )
}

function cellsOf(item: WorkItem, { name: called, at: clock }: { name: string; at: string }, narrow: boolean, tagged: boolean, onTag: (tag: string) => void): ReactElement[] {
  const project = item.kind === 'project' ? 'Several teams' : item.team
  const name = (
    <span className="k-row wk-name" key="name">
      <Mark state={markOf(item)} label={item.statusWord} />
      <span className="k-b5 k-ell" title={called}>
        {called}
      </span>
      {clock && whenOf(item.createdAt) !== clock && <span className="k-t13 k-m wk-at">{clock}</span>}
      {item.status === 'done_with_open_items' && <span className="k-t13 k-ask">{item.openPoints > 0 ? several(item.openPoints, 'open point') : 'open points'}</span>}
    </span>
  )
  const team = (
    <span key="team" className={`k-ell wk-line ${item.kind === 'project' ? 'k-m' : 'k-f2'}`} title={project}>
      {project}
      {item.archived && <span className="k-t13 k-m"> archived</span>}
    </span>
  )
  const at = (
    <time key="when" className="k-m" dateTime={item.createdAt} title={when(item.createdAt)}>
      {whenOf(item.createdAt)}
    </time>
  )
  if (narrow) return [name, team, at]
  return [
    name,
    team,
    ...(tagged
      ? [
          <span key="tags" className="k-row wk-cell-tags">
            {item.tags.map((t) => (
              <button type="button" key={t} className="k-tg" title={`Only work with the tag ${t}`} onClick={() => onTag(t)}>
                {t}
              </button>
            ))}
          </span>,
        ]
      : []),
    <span key="took" className="k-m">
      {tookOf(item)}
    </span>,
    <span key="cost" className="k-m">
      {item.usd === null ? '' : moneyCell(item.usd)}
    </span>,
    at,
  ]
}
