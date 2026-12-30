import { useState } from 'react'
import type { ReactElement } from 'react'
import { errorWords } from '../../api/client'
import { fetchFiles } from '../../api/projectContext'
import { stopNode } from '../../api/project'
import type { ProjectNode } from '../../api/project'
import { ClampText } from '../../components/ui/ClampText'
import { Confirm } from '../../components/ui/Dialog'
import { IconButton } from '../../components/ui/Button'
import { Mark, SAYS } from '../../components/ui/Mark'
import { Nothing } from '../../components/ui/States'
import { Meter } from '../../components/ui/controls'
import { Row, Table } from '../../components/ui/lists'
import type { NestNode } from '../team/map/nest'
import { useBox } from '../../hooks/useBox'
import { useRead } from '../../hooks/useRead'
import { moneyCell } from '../../lib/money'
import { capital, several } from '../../lib/words'
import { useProject } from './ProjectContext'
import { TeamPlan } from './TeamPlan'
import { FINAL, POLICY_WORDS, clean, word } from '../../lib/projectText'
import { BOX, flowOf, nameColumn } from './teamFlow'

const COLS = [
  { name: 'Built', width: '146px' },
  { name: 'Begins after', width: 'minmax(120px, 1fr)' },
  { name: 'Reads', width: 'minmax(72px, 2fr)' },
  { name: 'May change', width: 'minmax(124px, 0.8fr)' },
  { name: 'Spent', width: '60px', right: true },
  { name: <span className="sr-only">Stop</span>, width: '32px' },
]

/** The plan of the project: which team waits for which, and how far each is. A team opens as its own plan, workflow by workflow. */
export function ProjectPlan(): ReactElement {
  const { steps, whole: { view } } = useProject()
  if (steps.length === 0) return <div className="run-plan"><Nothing title="No plan yet" text="The Planner decides which teams are needed. They stand here as soon as it has." /></div>
  return steps.some((n) => n.id === view.at) ? <TeamPlan key={view.at} step={view.at} /> : <Teams />
}

function Teams(): ReactElement {
  const { snapshot, steps, names, runOf, whole: { go, nest, archived } } = useProject()
  const depts = steps.filter((n) => n.dept_id && (n.depends_on ?? []).length === 0).map((n) => n.dept_id as string)
  // what the first teams read: the files that you gave them
  const given = useRead(async () => new Map(await Promise.all(depts.map(async (d) => [d, (await fetchFiles(d).catch(() => null))?.files.filter((f) => f.enabled).map((f) => f.name) ?? []] as const))), depts.join())
  const [stopping, setStopping] = useState<ProjectNode | null>(null)
  // also a team that has not begun: then it does not begin
  const canStop = (n: ProjectNode): boolean => !archived && !FINAL.includes(snapshot.project.status) && !['done', 'failed', 'expired', 'cancelled'].includes(n.state)
  const circle = (n: ProjectNode): NestNode => nest!.byId.get(n.id) as NestNode
  const reads = (n: ProjectNode): string => {
    const files = given.read.status === 'ready' ? (given.read.data.get(n.dept_id ?? '') ?? []) : []
    return [...files, ...(n.depends_on ?? []).flatMap((id) => (names.has(id) ? [`what ${names.get(id)} made`] : []))].join(', ')
  }
  const shared = (snapshot.edges ?? []).filter((e) => e.kind === 'conflict' && names.has(e.from) && names.has(e.to) && steps.some((n) => n.id === e.to && n.state !== 'done'))

  return (
    <div className="run-plan pj-plan">
      {steps.length > 1 && <Flow />}
      <Table label="Every team" cols={[{ name: 'Team', width: nameColumn(longest(steps, names)) }, ...COLS]}>
        {steps.map((n) => {
          const c = circle(n), places = (n.scope ?? []).map(clean).filter(Boolean)
          return (
            <Row
              key={n.id}
              onOpen={() => go({ at: n.id })}
              cells={[
                <>
                  <Mark state={c.state} size={15} label={SAYS[c.state]} />
                  <span className="k-ell k-b5" title={c.name}>{c.name}</span>
                </>,
                c.total > 0 ? (
                  <span className="k-row run-built">
                    <Meter value={c.done} total={c.total} width={72} {...(c.done === c.total ? { tone: 'ok' as const } : {})} label={`${c.done} of ${c.total} built`} />
                    <span aria-hidden="true" className="k-t13 k-m k-num">{`${c.done} of ${c.total}`}</span>
                  </span>
                ) : (
                  <span className="k-t13 k-m">{capital(c.says ?? '')}</span>
                ),
                <Long text={(n.depends_on ?? []).flatMap((id) => names.get(id) ?? []).join(', ') || 'at once'} />,
                <Long text={reads(n)} />,
                <Long text={places.length ? places.join(', ') : mayChange(n)} mono={places.length > 0} />,
                <Spent of={n} />,
                canStop(n) &&<IconButton small icon="stop" label={`Stop ${c.name}`} onClick={() => setStopping(n)} />,
              ]}
            />
          )
        })}
      </Table>
      <div className="pj-notes k-t13 k-m">
        <p>Each team has its own plan and its own checks. Open one to see its workflows.</p>
        {shared.map((e) => (
          <p key={`${e.from}${e.to}`}>{`${names.get(e.from)} and ${names.get(e.to)} may change the same files, so one waits for the other.`}</p>
        ))}
        {snapshot.project.failure_policy && <p>{word(POLICY_WORDS, snapshot.project.failure_policy, '')}.</p>}
      </div>
      {snapshot.request && (
        <section className="pj-asked" aria-label="Your request">
          <h3>Your request</h3>
          <ClampText lines={5} text={snapshot.request} />
        </section>
      )}
      {stopping && <StopTeam node={stopping} name={names.get(stopping.id) as string} built={runOf(stopping.id)?.nest?.root.done ?? 0} onClose={() => setStopping(null)} />}
    </div>
  )
}

/** What a team that names no place of your folder may change in it. */
function mayChange({ grants, role }: ProjectNode): string {
  const folder = grants?.folder
  if (folder === 'edit') return 'everything in your folder'
  if (folder === 'read' || folder === 'inspect') return 'nothing, it only reads'
  return folder === 'none' && role === 'worker' ? 'only its own files' : ''
}

/** What a team cost so far. "+": some of its calls came without a price, so it can be more. */
function Spent({ of: { usd, calls, unpriced } }: { of: ProjectNode }): ReactElement {
  if (calls && typeof usd !== 'number') return <span title="Its calls came without a price">{several(calls, 'call')}</span>
  return <span title={unpriced ? `${several(unpriced, 'call')} came without a price` : undefined}>{`${moneyCell(usd ?? 0)}${unpriced ? '+' : ''}`}</span>
}

const Long = ({ text, mono }: { text: string; mono?: boolean }): ReactElement => (
  <span className={`k-ell k-f2 pj-long${mono ? ' k-num k-t13' : ''}`} title={text || undefined}>
    {text}
  </span>
)

const longest = (steps: readonly ProjectNode[], names: ReadonlyMap<string, string>): number => Math.max(0, ...steps.map((n) => names.get(n.id)?.length ?? 0))

/** Each team as a box, with a line from every team that it waits for. */
function Flow(): ReactElement {
  const { steps, names, whole: { nest, go } } = useProject()
  const [room, box] = useBox<HTMLDivElement>()
  const { boxes, lines, width, height, wide } = flowOf(steps, longest(steps, names), box?.w || undefined)
  return (
    <div className="pj-flow" role="group" aria-label="Which team waits for which">
      <div ref={room} style={{ height }}>
        <svg width={width} height={height} aria-hidden="true">
          <defs>
            <marker id="pj-tip" viewBox="0 0 8 10" refX="6" refY="5" markerWidth="8" markerHeight="10" orient="auto">
              <path d="M0 0l6 5-6 5" />
            </marker>
          </defs>
          {lines.map((l) => (
            <path key={`${l.from}${l.to}`} d={l.d} markerEnd="url(#pj-tip)" />
          ))}
        </svg>
        {boxes.map((b) => {
          const c = nest?.byId.get(b.id)
          if (!c) return null
          const note = c.total > 0 ? `${c.done} of ${c.total} built` : (c.says ?? '')
          return (
            <button key={b.id} type="button" className="pj-box" data-state={c.state} style={{ left: b.x, top: b.y, width: wide, height: BOX.h }} onClick={() => go({ at: b.id })} aria-label={`${c.name}: ${note}`}>
              <Mark state={c.state} />
              <span className="k-gr">
                <b className="k-ell">{c.name}</b>
                <small className="k-ell">{note}</small>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** "Stop Look?" The other teams go on; what waited for this one does not begin. */
function StopTeam({ node, name, built, onClose }: { node: ProjectNode; name: string; built: number; onClose: () => void }): ReactElement {
  const { steps, names, reload } = useProject()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const after = steps.filter((n) => n.depends_on?.includes(node.id)).map((n) => names.get(n.id))
  async function stop(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      await stopNode(node.id)
      onClose()
      reload()
    } catch (err) {
      setError(errorWords(err))
      setBusy(false)
    }
  }
  return (
    <Confirm
      title={`Stop ${name}?`}
      text={[built > 0 ? `What it has built stays.` : '', after.length ? `${after.join(' and ')} ${after.length === 1 ? 'waits' : 'wait'} for it and ${after.length === 1 ? 'does' : 'do'} not begin.` : '', 'Teams that do not need it go on.'].filter(Boolean).join(' ')}
      yes="Stop"
      no="Let it go on"
      busy={busy}
      error={error}
      onYes={() => void stop()}
      onClose={onClose}
    />
  )
}
