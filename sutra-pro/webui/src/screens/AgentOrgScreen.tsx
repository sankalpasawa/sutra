import '../styles/org.css'
import '../styles/run-side.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LinkButton } from '../components/ui/Button'
import { Tabs } from '../components/ui/controls'
import { Page } from '../components/ui/Page'
import { Failed, Nothing, Waiting } from '../components/ui/States'
import { useTeamList } from '../hooks/useTeamList'
import { useUnseenMessages } from '../hooks/useUnseenMessages'
import { isJob } from '../lib/faces'
import type { OrgView } from '../lib/routes'
import { AgentRecord } from './org/AgentRecord'
import { groupCircle } from './org/circles'
import { ListTools, OrgList } from './org/OrgList'
import type { Show } from './org/OrgList'
import { OrgChanges, waitingChanges } from './org/OrgChanges'
import { OrgMap } from './org/OrgMap'
import { TeamPanel } from './org/TeamPanel'
import type { Editing } from './org/TeamPanel'
import { headline } from './org/teams'
import { useOrg } from './org/useOrg'
import { useOrgFind } from './org/useOrgFind'

/** What an address asks for. Older links name the views "workflow" and "chart"; both are the map now. */
function readAddress(params: URLSearchParams): { view: OrgView; node: string; focus: string; change: number | null } {
  const said = params.get('view'), change = params.get('change') ?? ''
  const seq = /^\d{1,9}$/.test(change) ? Number(change) : null
  return { view: said === 'list' || said === 'changes' || said === 'map' ? said : seq !== null ? 'changes' : 'map', node: params.get('node') ?? '', focus: params.get('focus') ?? '', change: seq }
}

/** Everyone who works for you: as circles in circles, as a list, and what changed among them. What is open stands in the address, so Back closes it:
 *  `view=map|list|changes`, `node=` a team (its panel) or one of its five (`web.audit`, that record), `focus=` the group you stand in, `change=` one change. */
export function AgentOrgScreen(): ReactElement {
  const [params, setParams] = useSearchParams()
  const { view, node, focus, change } = readAddress(params)
  const org = useOrg(), list = useTeamList(), find = useOrgFind(org.groups), unseen = useUnseenMessages()
  const [show, setShow] = useState<Show>('all'), [editing, setEditing] = useState<Editing>(null)

  const go = useCallback(
    (to: Partial<Record<'view' | 'node' | 'focus' | 'change', string>>, replace = false) =>
      setParams((was) => {
        const next = new URLSearchParams(was)
        for (const [k, v] of Object.entries(to)) if (v) next.set(k, v)
          else next.delete(k)
        return next
      }, { replace }),
    [setParams],
  )

  /* ---- the column at the right ---- */
  // `focus` with the id of a team opens that team, as an address of the map once did
  const wanted = node || (org.teams.some((t) => t.id === focus) ? focus : '')
  const dot = wanted.lastIndexOf('.'), tail = wanted.slice(dot + 1), job = dot > 0 && isJob(tail) ? tail : null
  const team = org.teams.find((t) => t.id === wanted) ?? org.teams.find((t) => dot > 0 && t.id === wanted.slice(0, wanted.indexOf('.'))) ?? null
  const open = team?.id ?? ''
  const side = useRef<HTMLDivElement>(null), opener = useRef<HTMLElement | null>(null), before = useRef(open)
  useEffect(() => {
    if (open && !before.current) {
      const had = document.activeElement
      opener.current = had instanceof HTMLElement && had !== document.body ? had : null
      if (!side.current?.contains(had)) side.current?.focus({ preventScroll: true })
    } else if (!open && before.current && opener.current?.isConnected) opener.current.focus({ preventScroll: true })
    before.current = open
  }, [open])
  const openTeam = useCallback((id: string) => (setEditing(null), go({ node: id, change: '' })), [go])
  const close = useCallback(() => (setEditing(null), go({ node: '', ...(focus === wanted ? { focus: '' } : {}) })), [go, focus, wanted])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"]')) return
      e.preventDefault()
      close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close])

  const pending = waitingChanges(org.changes.data), empty = org.status === 'ready' && org.teams.length === 0
  const word = view === 'changes'
    ? { h1: !org.changes.data ? 'What changed among your teams' : pending.length ? `${pending.length} ${pending.length === 1 ? 'change waits' : 'changes wait'} for your yes.` : 'Nothing waits for your yes.', sub: 'A team is added, moved or joined only when you agree.' }
    : { h1: org.status === 'loading' ? 'Your teams' : headline(org.teams), sub: 'Everyone who works for you, and what they are busy with.' }

  const body = (): ReactElement => {
    if (org.status === 'error') return <Failed title="Your teams could not be read" onRetry={org.reload} />
    if (view === 'changes') return <OrgChanges org={org} marked={change} onPurpose={(id) => (go({ node: id }), setEditing('purpose'))} />
    if (org.status === 'loading') return <Waiting label="Loading your teams" />
    if (empty)
      return (
        <Nothing title="A team comes with your first project" text="Say what you want made. The Chief of Staff puts a team together for it, and it stands here from then on.">
          <LinkButton look="primary" icon="plus" to="/new">New project</LinkButton>
        </Nothing>
      )
    if (view === 'list') return <OrgList teams={org.teams} groups={org.groups} costs={org.costs} show={show} find={find} picked={open} unseen={unseen.nodes} onOpen={openTeam} />
    return <OrgMap groups={org.groups} find={find} at={focus.startsWith('group:') ? focus : focus && focus !== wanted ? groupCircle(focus) : ''} picked={open} onStep={(id) => go({ focus: id })} onOpen={openTeam} />
  }

  const panel = team && (
    <div className="rs" ref={side} tabIndex={-1}>
      {job ? (
        <AgentRecord key={wanted} team={team.id} name={team.name} job={job} onBack={() => go({ node: team.id })} onClose={close} />
      ) : (
        <TeamPanel
          key={team.id}
          team={team}
          teams={org.teams}
          parts={org.chart?.parts.get(team.id) ?? []}
          editing={editing}
          onEdit={setEditing}
          onAgent={(fn) => go({ node: `${team.id}.${fn}` })}
          onTeam={openTeam}
          onSeen={() => unseen.markNodeSeen(team.id)}
          onChanged={() => (list.reload(), org.reload())}
          onClose={close}
        />
      )}
    </div>
  )

  return (
    <Page
      label="Agent Org"
      title="Agent Org"
      flush={view === 'map' && org.status === 'ready' && !empty}
      fixed={view === 'map' && org.status === 'ready' && !empty}
      tabs={
        <Tabs
          label="Views of the Agent Org"
          items={[{ key: 'map', label: 'Map', icon: 'nest' }, { key: 'list', label: 'List', icon: 'list' }, { key: 'changes', label: 'Changes', icon: 'history', count: pending.length || undefined }]}
          on={view}
          onPick={(key) => go({ view: key === 'map' ? '' : key, change: '' })}
        />
      }
      actions={<LinkButton icon="plus" to="/new">New team</LinkButton>}
      h1={word.h1}
      sub={word.sub}
      tools={view === 'list' && org.status === 'ready' && !empty ? <ListTools teams={org.teams} show={show} onShow={setShow} find={find} /> : undefined}
      right={panel}
    >
      {body()}
    </Page>
  )
}
