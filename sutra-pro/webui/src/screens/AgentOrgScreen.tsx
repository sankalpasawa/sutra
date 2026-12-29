import '../styles/graph-live.css'
import '../styles/workflow-graph.css'
import '../styles/org-find.css'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import type { TeamRow } from '../api/orgTeams'
import { marksOf, fetchFind, findChatRows, findLit, quietWire, runningTeams, type ChartNodeOut, type FindChatRow, type FoundOut } from '../api/graph'
import { ORG_SESSION_ID, sendOrgMessage } from '../api/orgChat'
import { WorkflowGraphPane } from '../components/graph/WorkflowGraphPane'
import { WebGLBoundary } from '../three/WebGLBoundary'
import { Icon } from '../components/ui/Icon'
import { StatusDot } from '../components/shell/StatusDot'
import { useOrgChart } from '../hooks/useOrgChart'
import { useTeamList } from '../hooks/useTeamList'
import { useTeamQuiet } from '../hooks/useTeamQuiet'
import { teamRoute } from '../lib/routes'
import { useUnseenMessages } from '../hooks/useUnseenMessages'
import { NodeDrawer } from '../components/node/NodeDrawer'
import { TeamCards } from '../components/org/TeamCards'
import { ChangeLog } from '../components/org/ChangeLog'
import { DriftNotes } from '../components/org/DriftNotes'
import { OrgNodeCard } from '../components/org/OrgNodeCard'
import { TeamSessions } from '../components/org/TeamSessions'

const SolarSystem = lazy(() => import('../three/SolarSystem'))

type View = 'workflow' | 'chart' | 'map'
type Mode = 'graph' | 'list'

const SUBTITLE: Record<View, string> = {
  workflow: 'Your live workflow: every department, function and step, coloured by what it is doing now. Drag to pan, scroll to zoom, Fit to come back.',
  chart: 'Your org: every department and division under the one it reports to. The log shows what the chat agent changed.',
  map: 'Your teams orbiting Sutra Pro — colour is state. Drag to orbit, scroll to zoom.',
}

/** The Map's 2D fallback (no WebGL): the same teams as a list, each opening its team page. */
function TeamList({ teams }: { teams: TeamRow[] }): ReactElement {
  return (
    <ul className="org-list" aria-label="Teams">
      {teams.map((t) => (
        <li key={t.id}>
          <StatusDot tone={t.tone} word={t.word} still={t.quietS !== undefined} />
          <Link to={teamRoute(t.id)}>{t.name}</Link>
        </li>
      ))}
    </ul>
  )
}

/** The two views a link can name (`?view=`); the Map has no deep link. */
const parseView = (v: string | null): 'workflow' | 'chart' | null => (v === 'workflow' || v === 'chart' ? v : null)
/** A change-log sequence number (`?change=`): a whole number, or nothing. */
const parseSeq = (v: string | null): number | null => (v !== null && /^\d{1,9}$/.test(v) ? Number(v) : null)

/** Agent Org — the live workflow graph (GET /api/graph) and the live org chart (GET /api/chart), each as
 *  a react-three-fiber scene (WorkflowGraphPane; the 2D renderer is only its no-WebGL / reduced-motion fallback) or a collapsed List
 *  of the same nodes, plus a Map of the projects. The workflow
 *  graph has Overview/Detail and (with a selected team) This-team/All-teams; the org chart has the change
 *  log, the chart-notes panel, a find box and node-card actions. All read live data; on a failed load the
 *  banner shows and the last good picture stays — never a sample org. Every link out of the screen stays in the app
 *  (a team card, 'Open team page' and the drawer's agent link go to /team/<id>).
 *
 *  Deep links (what the old pages' links become): `?view=workflow|chart` picks the view, `?node=<id>` opens that node
 *  (the drawer in the workflow view, the card in the org chart) and `?change=<seq>` selects that change.
 *
 *  Three things the picture is wired to:
 *   - unseen-message dots: `useUnseenMessages` (GET /api/chats + the `chat.message` frames of /api/events)
 *     says which chats hold a message the owner has not seen; the box with that chat gets the dot, and
 *     opening the node clears it.
 *   - find: GET /api/find (insight.py:63) answers teams AND chat messages. Both are rows; a chat row opens
 *     that chat at /chat/{session id}.
 *   - a drift note's suggestion: "Say" posts the words to the org chat for real
 *     (POST /api/chats/cs_org/messages, agent.py:78-93) and goes to the chat. */
export function AgentOrgScreen(): ReactElement {
  const [params] = useSearchParams()
  const paramView = parseView(params.get('view'))
  const paramNode = params.get('node')
  const paramChange = params.get('change')
  const [view, setView] = useState<View>('workflow')
  const [mode, setMode] = useState<Mode>('graph')
  const [level, setLevel] = useState<'chart' | 'full'>('chart')
  const [scope, setScope] = useState<'all' | 'this'>('all')
  const [focusDept, setFocusDept] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [drawerId, setDrawerId] = useState<string | null>(null)
  /** The team whose Claude sessions are open (the node card's "See the team's sessions"). */
  const [sessionsFor, setSessionsFor] = useState<string | null>(null)
  const [changeSeq, setChangeSeq] = useState<number | null>(null)
  const [find, setFind] = useState('')
  const [findRows, setFindRows] = useState<FoundOut[]>([])
  const [findChats, setFindChats] = useState<FindChatRow[]>([])
  const [findDone, setFindDone] = useState(false)
  const [say, setSay] = useState<{ state: 'sending' | 'failed'; error?: string } | null>(null)

  const navigate = useNavigate()
  const { status: teamsStatus, teams } = useTeamList()

  const org = useOrgChart({ level, deptFilter: scope === 'this' ? focusDept : null })
  // D621: a box the engine reports running whose team has nothing active says waiting (the verdict is shared with the sidebar and the cards: one read per team)
  const quiet = useTeamQuiet(useMemo(() => runningTeams(org.workflowWire), [org.workflowWire]))
  const workflowWire = useMemo(() => quietWire(org.workflowWire, quiet), [org.workflowWire, quiet])
  const unseen = useUnseenMessages()

  // "This team" focuses on the team of the selected node (its own id when it is a department).
  const onThisTeam = (): void => {
    const n = org.workflowWire.nodes?.find((x) => x.id === selectedId)
    const dept = n ? (n.kind === 'department' ? (n.id as string) : (n.dept_id as string | null) ?? null) : null
    setFocusDept(dept)
    setScope('this')
  }

  // id-spaces differ per view; drop the selection + card on a view switch (not one a deep link just made)
  const keepSelection = useRef(false)
  useEffect(() => {
    if (keepSelection.current) {
      keepSelection.current = false
      return
    }
    setSelectedId(null)
    setDrawerId(null)
    setSessionsFor(null)
  }, [view])

  // debounced find (chart view only): the teams AND the chat-message hits of GET /api/find
  useEffect(() => {
    if (view !== 'chart') return
    const words = find.trim()
    if (words.length < 2) {
      setFindRows([])
      setFindChats([])
      setFindDone(false)
      return
    }
    let alive = true
    const t = setTimeout(() => {
      fetchFind(words)
        .then((out) => {
          if (!alive) return
          setFindRows(Array.isArray(out.teams) ? out.teams : [])
          setFindChats(findChatRows(out))
          setFindDone(true)
        })
        .catch(() => {
          if (!alive) return
          setFindRows([])
          setFindChats([])
          setFindDone(true)
        })
    }, 220)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [find, view])

  /* ---- unseen-message dots: a box gets one when its chat holds a message the owner has not seen.
   *      A workflow node carries its own `chat_session_id`; an org-chart box carries none, so the
   *      node→session map GET /api/chats gave the hook answers for it. */
  const wireNow = view === 'workflow' ? org.workflowWire : org.chartWire
  const sessionOfNode = (nodeId: string): string | null => {
    const n = (wireNow.nodes ?? []).find((x) => x.id === nodeId)
    const sid = n && typeof n.chat_session_id === 'string' ? n.chat_session_id : ''
    return sid === '' ? null : sid
  }
  const unread = useMemo(() => {
    const out = new Set<string>()
    ;(wireNow.nodes ?? []).forEach((n) => {
      const id = typeof n.id === 'string' ? n.id : ''
      if (id === '') return
      const sid = typeof n.chat_session_id === 'string' ? n.chat_session_id : ''
      if ((sid !== '' && unseen.sessions.has(sid)) || unseen.nodes.has(id)) out.add(id)
    })
    return out
  }, [wireNow, unseen.sessions, unseen.nodes])

  // Opening a node's chat is the owner seeing it: the dot goes at once (graph_view.markSeen).
  const openNode = (id: string): void => {
    setDrawerId(id)
    const sid = sessionOfNode(id)
    if (sid) unseen.markSeen(sid)
    unseen.markNodeSeen(id)
  }

  // The deep-link parameters, read when they change (not on every render): the view, the node and the change they name.
  const appliedLink = useRef<string | null>(null)
  useEffect(() => {
    const key = `${paramView ?? ''}|${paramNode ?? ''}|${paramChange ?? ''}`
    if (appliedLink.current === key) return
    appliedLink.current = key
    const nextView = paramView ?? view
    if (nextView !== view) {
      keepSelection.current = true
      setView(nextView)
    }
    const seq = parseSeq(paramChange)
    if (seq !== null) setChangeSeq(seq)
    if (paramNode !== null && paramNode !== '') {
      if (nextView === 'chart') setSelectedId(paramNode)
      else openNode(paramNode)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applied once per distinct link; `view` and `openNode` are read at that moment
  }, [paramView, paramNode, paramChange])

  // A chat hit opens that chat (the app's own /chat/{sid} route) and its dot goes with it.
  const openChat = (row: FindChatRow): void => {
    if (row.route === null) return
    unseen.markSeen(row.sessionId)
    navigate(row.route)
  }

  /* ---- a drift note's suggestion, said to the org chat for real: POST /api/chats/cs_org/messages */
  const onSay = (text: string): void => {
    const words = text.replace(/\s+/g, ' ').trim()
    if (words === '' || say?.state === 'sending') return
    setSay({ state: 'sending' })
    sendOrgMessage(words)
      .then(() => {
        setSay(null)
        navigate(`/chat/${ORG_SESSION_ID}`)
      })
      .catch((err: unknown) => setSay({ state: 'failed', error: err instanceof Error ? err.message : 'Sutra Pro could not be reached.' }))
  }

  const marks = useMemo(() => marksOf(org.changes, changeSeq), [org.changes, changeSeq])
  const parentOf = useMemo(() => {
    const m = new Map<string, string | null>()
    org.chartNodes.forEach((n) => m.set(n.id, n.parent_id ?? null))
    return m
  }, [org.chartNodes])
  const dim = useMemo(() => {
    if (view !== 'chart' || findRows.length === 0) return null
    const lit = findLit(findRows, parentOf)
    return { hits: new Set(lit.hits), ancestors: new Set(lit.ancestors) }
  }, [view, findRows, parentOf])

  const selectedChartNode: ChartNodeOut | null = view === 'chart' && selectedId ? org.chartNodes.find((n) => n.id === selectedId) ?? null : null
  const ring = view === 'chart' && selectedChartNode?.kind === 'department' ? selectedChartNode.id : null

  const loading = org.status === 'loading'
  const errored = org.status === 'error'
  const errorText = errored ? 'Could not load your org from Sutra Pro right now. It will fill in once the connection is back.' : null

  const stage = (): ReactElement => {
    if (view === 'map') {
      return (
        <>
          <WebGLBoundary fallback={<TeamList teams={teams} />}>
            <Suspense fallback={<div className="graph-loading">Loading map…</div>}>
              <SolarSystem teams={teams} />
            </Suspense>
          </WebGLBoundary>
          {teamsStatus === 'error' && <p className="org-note">Could not load your teams right now.</p>}
          {teamsStatus !== 'error' && teams.length === 0 && (
            <p className="org-note">{teamsStatus === 'loading' ? 'Loading your teams…' : 'No teams yet — they orbit here once you start a project.'}</p>
          )}
        </>
      )
    }
    if (loading) return <div className="graph-loading">Loading your org…</div>
    const wire = view === 'workflow' ? workflowWire : org.chartWire
    return (
      <WorkflowGraphPane
        wire={wire}
        mode={view === 'workflow' ? 'graph' : 'chart'}
        view={mode}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onOpen={view === 'workflow' ? openNode : undefined}
        marks={view === 'chart' ? marks : undefined}
        ring={ring}
        unread={unread}
        live={org.live}
        error={errorText}
        dim={dim}
      />
    )
  }

  return (
    <div className="orgscreen">
      <div className="topbar org-top">
        <div>
          <h1 className="bric">Agent Org</h1>
          <div className="sub">{SUBTITLE[view]}</div>
          {view !== 'map' && org.changeLine && (
            <div className="org-drift">
              <Icon name="recipe" size={14} />
              {org.changeLine}
            </div>
          )}
        </div>
        <div className="org-controls">
          <div className="seg" role="group" aria-label="View">
            <button type="button" className={view === 'workflow' ? 'on' : ''} onClick={() => setView('workflow')} aria-pressed={view === 'workflow'}>
              Workflow
            </button>
            <button type="button" className={view === 'chart' ? 'on' : ''} onClick={() => setView('chart')} aria-pressed={view === 'chart'}>
              Org chart
            </button>
            <button type="button" className={view === 'map' ? 'on' : ''} onClick={() => setView('map')} aria-pressed={view === 'map'}>
              Map
            </button>
          </div>
          {view !== 'map' && (
            <div className="seg" role="group" aria-label="Show as">
              <button type="button" className={mode === 'graph' ? 'on' : ''} onClick={() => setMode('graph')} aria-pressed={mode === 'graph'}>
                Graph
              </button>
              <button type="button" className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')} aria-pressed={mode === 'list'}>
                List
              </button>
            </div>
          )}
          {view === 'workflow' && (
            <>
              <div className="seg" role="group" aria-label="How much to show">
                <button type="button" className={level === 'chart' ? 'on' : ''} onClick={() => setLevel('chart')} aria-pressed={level === 'chart'}>
                  Overview
                </button>
                <button type="button" className={level === 'full' ? 'on' : ''} onClick={() => setLevel('full')} aria-pressed={level === 'full'}>
                  Detail
                </button>
              </div>
              <div className="seg" role="group" aria-label="Which teams">
                <button type="button" className={scope === 'this' ? 'on' : ''} onClick={onThisTeam} aria-pressed={scope === 'this'} disabled={!selectedId}>
                  This team
                </button>
                <button type="button" className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')} aria-pressed={scope === 'all'}>
                  All teams
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {view === 'workflow' && <TeamCards />}

      <div className={`org-stage${view === 'chart' ? ' org-stage-split' : ''}`}>
        <div className="org-stage-main">{stage()}</div>

        {view === 'chart' && (
          <aside className="org-side">
            <div className="org-find">
              <Icon name="search" size={15} />
              <input type="text" value={find} placeholder="Find a team or its work…" aria-label="Find a team" onChange={(e) => setFind(e.target.value)} />
            </div>
            {findRows.length > 0 && (
              <>
                <p className="rfhead">Found in teams</p>
                <ul className="org-findrows" aria-label="Found teams">
                  {findRows.map((r) => (
                    <li key={r.node_id}>
                      <button type="button" className="linkbtn" onClick={() => setSelectedId(r.node_id ?? null)}>
                        {r.address || r.team_name || r.node_id}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {findChats.length > 0 && (
              <>
                <p className="rfhead">Found in chats</p>
                <ul className="org-findrows" aria-label="Found chats">
                  {findChats.map((r) => (
                    <li key={r.sessionId} className="rfmsg">
                      {r.route === null ? (
                        <span className="rfname">{r.label}</span>
                      ) : (
                        <button type="button" className="linkbtn rfname" onClick={() => openChat(r)}>
                          {r.label}
                        </button>
                      )}
                      {(r.snippet !== '' || r.older) && (
                        <span className="rfsnip">
                          {r.snippet}
                          {r.older ? (r.snippet === '' ? 'older chat' : ' · older chat') : ''}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {findDone && findRows.length === 0 && findChats.length === 0 && <p className="oc-none">Nothing found.</p>}
            {selectedChartNode && (
              <OrgNodeCard
                node={selectedChartNode}
                nodes={org.chartNodes}
                mark={marks[selectedChartNode.id]}
                onClose={() => setSelectedId(null)}
                onShowInGraph={(id) => {
                  setView('workflow')
                  setSelectedId(id)
                }}
                onOpenChat={openNode}
                onOpenTeam={(id) => navigate(teamRoute(id))}
                onOpenSessions={setSessionsFor}
              />
            )}
            <ChangeLog changes={org.changes} selectedSeq={changeSeq} onSelect={(seq) => setChangeSeq((prev) => (prev === seq ? null : seq))} />
            <DriftNotes out={org.notes} onNodeClick={(id) => setSelectedId(id)} onSay={onSay} />
            {say && (
              <p className="oc-saystate" role="status">
                {say.state === 'sending' ? 'Saying it to Sutra…' : `It was not said: ${say.error ?? 'Sutra Pro could not be reached.'}`}
              </p>
            )}
          </aside>
        )}
      </div>

      {drawerId && <NodeDrawer nodeId={drawerId} onClose={() => setDrawerId(null)} />}
      {sessionsFor && (
        <TeamSessions
          deptId={sessionsFor}
          name={(org.chartNodes.find((n) => n.id === sessionsFor)?.name ?? '').trim() || sessionsFor}
          onClose={() => setSessionsFor(null)}
        />
      )}
    </div>
  )
}
