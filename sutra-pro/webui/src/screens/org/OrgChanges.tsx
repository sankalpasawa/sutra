import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { ORG_SESSION_ID, sendOrgMessage } from '../../api/orgChat'
import { decideChange, fetchImpact } from '../../api/org'
import type { Change, ChartNote } from '../../api/org'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import type { IconName } from '../../components/ui/Icon'
import { Title } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { Failed, Waiting } from '../../components/ui/States'
import { sectionsStore } from '../../hooks/useSections'
import { clock, day, when } from '../../lib/when'
import { NotRead } from '../team/side/parts'
import { useRead } from '../../hooks/useRead'
import { noPurpose } from './teams'
import type { OrgTeam } from './teams'
import type { Org } from './useOrg'

/** So many changes stand open, and so many points that are worth a look; the others come with a press. */
const FIRST = 7, LOOKS = 6

export const waitingChanges = (list: readonly Change[] | null): Change[] => (list ?? []).filter((c) => c.status === 'pending_approval')

const BY: Record<Change['by'], string> = { you: 'by you', team: 'by the Chief of Staff', app: 'by Sutra Pro' }
const END: Partial<Record<Change['status'], string>> = { rejected: 'You said no, so nothing changed.', stale: 'The company had changed in between, so it was not done.', failed: 'It could not be done, so nothing changed.' }

const names = (list: readonly string[]): ReactElement => (
  <>
    {list.map((n, i) => (
      <span key={n}>
        {i > 0 && (i === list.length - 1 ? ' and ' : ', ')}
        <b>{n}</b>
      </span>
    ))}
  </>
)
/** The first line of every company, which the app writes about its own chart (BOOTSTRAP_SUMMARY in orchestrator/chart.py). */
const began = (c: Change): boolean => c.by === 'app' && c.summary === 'Started the org chart'
/** A project that you renamed or deleted. Deleting one is written down as a name too ("Pulse (deleted 23 Nov)", orchestrator/team_admin.py), so that its own is
 *  free again. The new name comes from the reason: both names may hold the word "to". */
function renamed(c: Change): { was: string; now: string; gone: boolean } | null {
  const now = c.status === 'applied' ? /^The owner renamed a project to (.+)$/.exec(c.reason)?.[1] : undefined, end = ` to ${now}`
  if (!now || !c.summary.startsWith('Renamed ') || !c.summary.endsWith(end)) return null
  return { was: c.summary.slice('Renamed '.length, -end.length), now, gone: / \(deleted \d{1,2} [A-Z][a-z]{2}\)( \d+)?$/.test(now) }
}
/** "Newsletter was added", with the names the teams have now; anything else in the words that were written down with it. */
function what(c: Change, teams: ReadonlyMap<string, OrgTeam>): ReactElement {
  if (began(c)) return <>Your company began</>
  const named = renamed(c)
  if (named?.gone) return <><b>{named.was}</b> was deleted</>
  if (named) return <><b>{named.was}</b> is now called <b>{named.now}</b></>
  const purpose = c.status === 'applied' && /^Changed the purpose of ([^;]+)$/.exec(c.summary)?.[1]
  if (purpose) return <><b>{purpose}</b> has a new purpose</>
  // a project that is deleted by now is not among the teams, but the reason has the name you gave it
  const made = c.status === 'applied' && /^The owner made the project (.+)$/.exec(c.reason)?.[1]
  if (made && c.added.length > 0 && !c.added.some((id) => teams.has(id))) return <><b>{made}</b> was added</>
  const added = c.status === 'applied' && c.moved.length + c.archived.length === 0 ? c.added.flatMap((id) => teams.get(id)?.name ?? []) : []
  return added.length ? <>{names(added)} {added.length === 1 ? 'was' : 'were'} added</> : <>{c.summary || 'The company changed'}</>
}
const iconOf = (c: Change): IconName => (renamed(c)?.gone ? 'trash' : c.status !== 'applied' ? 'x' : c.archived.length ? 'archive' : c.moved.length ? 'folder' : c.added.length > 1 ? 'users' : c.added.length ? 'plus' : 'pen')

const TO_DO: Record<string, string> = { Added: 'Add', Moved: 'Move', Renamed: 'Rename', Changed: 'Change', Merged: 'Merge', Split: 'Split' }
/** The log writes a change down as done ("Added the Web team"). One that still waits is not done, so it is said as a thing to do. */
const toDo = (summary: string): string => summary.replace(/(^|; )([A-Z][a-z]+)\b/g, (all, gap: string, verb: string) => (TO_DO[verb] ? gap + TO_DO[verb] : all))
/** What you did yourself says so in its first line already: the task and the reason that are written down with it say it again. */
const OWN = /^(New project |The owner made the project |Rename to |The owner renamed a project to |You said what the team is for)/
/** For what it was, and why; the same words stand there once. */
function why(c: Change): string {
  const task = OWN.test(c.task) ? '' : c.task, reason = END[c.status] ?? (OWN.test(c.reason) || c.reason === c.task ? '' : c.reason)
  return `${BY[c.by]}${task && `, for “${task}”`}${reason && `. ${reason}`}`
}

/** One change that waits for your yes. */
function Asking({ c, first, onDone }: { c: Change; first: boolean; onDone: () => void }): ReactElement {
  const { read } = useRead(() => fetchImpact(c.id), c.id)
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null), [wrong, setWrong] = useState(false)
  const answer = (yes: boolean): void => {
    setBusy(yes ? 'yes' : 'no')
    setWrong(false)
    decideChange(c.id, yes).then(onDone, () => (setBusy(null), setWrong(true)))
  }
  const { lines, refused } = read.status === 'ready' ? read.data : { lines: [], refused: false }, title = toDo(c.summary)
  return (
    <section className="k-cd ask org-ask" aria-label={title}>
      <Mark state="ask" />
      <div className="k-gr k-col">
        <h2 className="k-t16 k-wrap">{title}</h2>
        {c.reason && <p className="k-t14 k-f2 k-wrap">{c.reason}</p>}
        {lines.length > 0 && (
          <ul className="k-t13 k-m">
            {lines.map((l) => (
              <li key={l} className="k-wrap">{l}</li>
            ))}
          </ul>
        )}
        {wrong && <p className="k-t13 k-bad" role="alert">Your answer did not arrive. Try again.</p>}
        <div className="k-row org-acts">
          <Button look="ghost" disabled={busy !== null} onClick={() => answer(false)}>No, leave it</Button>
          <Button look={first ? 'primary' : undefined} disabled={busy !== null || refused} onClick={() => answer(true)}>Yes, do it</Button>
        </div>
      </div>
    </section>
  )
}

export interface OrgChangesProps {
  org: Org
  /** The change an address names; it is marked and comes into view. */
  marked: number | null
  onPurpose: (team: string) => void
}

/** What waits for your yes, what changed and who did it, and what is worth a look. */
export function OrgChanges({ org, marked, onPurpose }: OrgChangesProps): ReactElement {
  const { changes, notes } = org, all = changes.data ?? [], log = all.filter((c) => c.status !== 'pending_approval')
  const [open, setOpen] = useState(false)
  const teams = new Map(org.teams.map((t) => [t.id, t])), here = useRef<HTMLLIElement>(null)
  const far = marked !== null && log.findIndex((c) => c.seq === marked) >= FIRST
  const shown = open || far ? log : log.slice(0, FIRST), now = new Date()
  useEffect(() => {
    here.current?.scrollIntoView?.({ block: 'center' })
  }, [marked, changes.data === null])

  if (!changes.data) return changes.failed ? <Failed title="The changes could not be read" error={changes.error} onRetry={changes.again} /> : <Waiting label="Loading what changed" />
  return (
    <div className="org-changes">
      <div className="k-gr k-col">
        {waitingChanges(all).map((c, i) => (
          <Asking key={c.id} c={c} first={i === 0} onDone={org.reload} />
        ))}
        <Title>What changed</Title>
        {log.length === 0 && <p className="k-t14 k-m">Nothing has changed yet.</p>}
        <ol className="org-log">
          {shown.map((c) => {
            const today = day(c.at, now) === 'today'
            return (
              <li key={c.seq} ref={c.seq === marked ? here : undefined} aria-current={c.seq === marked || undefined}>
                <time dateTime={c.at} title={when(c.at, now)}>{today ? clock(c.at) : day(c.at, now)}</time>
                <Icon name={iconOf(c)} size={15} />
                <div className="k-gr">
                  <p className="k-wrap">{what(c, teams)}</p>
                  {!began(c) && <p className="k-t13 k-m k-wrap">{why(c)}</p>}
                </div>
              </li>
            )
          })}
        </ol>
        {shown.length < log.length && (
          <Button look="ghost" icon="down" className="org-more" onClick={() => setOpen(true)}>
            The {log.length - shown.length} before that
          </Button>
        )}
      </div>
      <Look list={notes.data} failed={notes.failed} again={notes.again} teams={teams} onPurpose={onPurpose} />
    </div>
  )
}

/** What the company notes about itself: teams with no purpose, one that nobody uses, two that do the same. */
function Look({ list, failed, again, teams, onPurpose }: { list: ChartNote[] | null; failed: boolean; again: () => void; teams: ReadonlyMap<string, OrgTeam>; onPurpose: (team: string) => void }): ReactElement | null {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(-1), [wrong, setWrong] = useState(''), [every, setEvery] = useState(false)
  // the teams without a purpose are one line, not one each
  const rows = (list ?? []).filter((n) => n.kind !== 'no_purpose' && !n.nodes.every((x) => teams.get(x.id)?.archived)), without = noPurpose([...teams.values()]), first = LOOKS - (without ? 1 : 0)
  if (!list && failed) return <aside className="k-cd org-look"><NotRead what="What is worth a look" onRetry={again} /></aside>
  if (rows.length === 0 && !without) return null
  const say = (n: ChartNote, i: number): void => {
    setBusy(i)
    setWrong('')
    sendOrgMessage(n.say).then(() => navigate(`/chat/${ORG_SESSION_ID}`), () => (setBusy(-1), setWrong('It could not be said. Try again.')))
  }
  const act = (n: ChartNote, i: number): ReactElement | null => {
    const team = teams.get(n.nodes[0]?.id ?? '')
    if (n.kind === 'quiet' && team) return <Button small onClick={() => void sectionsStore.archiveTeam(team.id, `${team.name} is in the archive.`)}>Archive</Button>
    return n.kind === 'overlap' && n.say ? <Button small disabled={busy >= 0} title={`Says to the Chief of Staff: ${n.say}`} onClick={() => say(n, i)}>Ask for it</Button> : null
  }
  const words = (n: ChartNote): [string, string] => {
    const [a, b] = n.nodes.map((x) => x.label)
    if (n.kind === 'quiet') return [n.words, 'Archive it when it is not needed; it can come back at any time.']
    const same = /(\d+)%/.exec(n.words)?.[1]
    return [`${a} and ${b} look alike`, same ? `${same}% of the words in their names and purposes are the same.` : n.words]
  }
  return (
    <aside className="k-cd org-look" aria-label="Worth a look">
      <Title n={rows.length + (without ? 1 : 0)}>Worth a look</Title>
      <ul>
        {without && (
          <li>
            <div className="k-gr">
              <p className="k-wrap">{without.says}</p>
              <p className="k-t13 k-m k-wrap">A team that says what it is for can be found.</p>
            </div>
            <Button small onClick={() => onPurpose(without.first)}>Write one</Button>
          </li>
        )}
        {(every ? rows : rows.slice(0, first)).map((n, i) => {
          const [title, sub] = words(n)
          return (
            <li key={i}>
              <div className="k-gr">
                <p className="k-wrap">{title}</p>
                <p className="k-t13 k-m k-wrap">{sub}</p>
              </div>
              {act(n, i)}
            </li>
          )
        })}
      </ul>
      {!every && rows.length > first && (
        <Button small look="ghost" icon="down" className="org-more" onClick={() => setEvery(true)}>
          {rows.length - first} more
        </Button>
      )}
      {wrong && <p className="k-t13 k-bad" role="alert">{wrong}</p>}
    </aside>
  )
}
