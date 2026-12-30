import { useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { fetchLibraryUses } from '../../api/agentStory'
import type { LibraryUse } from '../../api/agentStory'
import { fetchAuditScores } from '../../api/auditScores'
import type { AuditScores } from '../../api/auditScores'
import type { ProjectNode } from '../../api/project'
import { Button, LinkButton } from '../../components/ui/Button'
import { Fold } from '../../components/ui/Fold'
import { Icon } from '../../components/ui/Icon'
import { Mark, SAYS } from '../../components/ui/Mark'
import { Nothing } from '../../components/ui/States'
import { Meter } from '../../components/ui/controls'
import { KeyValue, Row, Table, Wf } from '../../components/ui/lists'
import { money } from '../../lib/money'
import { howLong } from '../../lib/when'
import { libraryRoute, teamRoute } from '../../lib/routes'
import { libraryEntry } from '../library/libraryParams'
import { tooFewWords } from '../library/words'
import { useRun } from '../team/RunContext'
import { tagOf } from '../team/map/nest'
import { PlanView } from '../team/plan/PlanView'
import { Coming, NotRead, Part } from '../team/side/parts'
import { useRead } from '../../hooks/useRead'
import { stampOf } from '../team/side/words'
import { capital, sentence, several } from '../../lib/words'
import { OfTeam, useProject } from './ProjectContext'
import { whyEnded } from './projectStanding'
import { clean } from '../../lib/projectText'

/** One team's part of the plan: how it stands and what it took, its workflows as on its own page, and how the work was judged. */
export function TeamPlan({ step }: { step: string }): ReactElement {
  const { steps, names, lost, whole: { go, nest } } = useProject()
  const node = steps.find((n) => n.id === step) as ProjectNode, circle = nest?.byId.get(step)
  return (
    <div className="pj-team">
      <header>
        <Button look="ghost" small icon="back" onClick={() => go({ at: '' })}>
          All teams
        </Button>
        {circle && <Mark state={circle.state} label={SAYS[circle.state]} />}
        <h2 className="k-ell">{names.get(step)}</h2>
        <span className="k-gr" />
        {circle && circle.kids.length > 0 && (
          <Button small icon="tree" onClick={() => go({ tab: 'map', at: step })}>
            On the map
          </Button>
        )}
        {node.dept_id && (
          <LinkButton small look="ghost" end="right" to={teamRoute(node.dept_id, { run: node.run_id ?? undefined })}>
            Its own page
          </LinkButton>
        )}
      </header>
      <Facts node={node} />
      <OfTeam step={step} empty={lost.includes(step) ? null : <Nothing title="It has not begun" text={circle?.says ? `${capital(circle.says)}.` : undefined} />}>
        <PlanView />
        <Judged />
      </OfTeam>
    </div>
  )
}

function Facts({ node }: { node: ProjectNode }): ReactElement {
  const { snapshot, names } = useProject()
  // the server cuts a title without a sign that it did
  const cut = clean(snapshot.request).startsWith(`${node.title} `)
  const why = sentence(whyEnded(node, snapshot.project))
  return (
    <div className="pj-facts">
      {why && node.state !== 'done' && <p className="k-t14 k-bad">{why}</p>}
      <KeyValue
        width={104}
        rows={[
          !!node.title && node.title !== names.get(node.id) && ['Its part', cut ? `${node.title}…` : node.title],
          (node.attempt ?? 1) > 1 && ['Tries', `This is try ${node.attempt}.`],
          !!node.calls && ['It took', [several(node.calls, 'call'), node.minutes ? howLong(node.minutes * 60) : '', typeof node.usd === 'number' ? `${money(node.usd)}${node.unpriced ? ' or more' : ''}` : 'no price yet'].filter(Boolean).join(', ')],
        ]}
      />
    </div>
  )
}

/** How the plan and each workflow were judged, and what came from the Library. Each is a read of its own: one that fails leaves the other. */
function Judged(): ReactElement {
  const { deptId, run, state } = useRun()
  const of = run ?? state.runId, stamp = `${of}|${stampOf(state)}`
  const scores = useRead(() => fetchAuditScores(deptId, run), stamp)
  const uses = useRead(() => fetchLibraryUses(deptId, of), stamp)
  return (
    <div className="pj-judged">
      <Part title="How it was judged">{scores.read.status === 'loading' ? <Coming label="Loading the scores" /> : scores.read.status === 'failed' ? <NotRead what="The scores" onRetry={scores.again} /> : <Scores of={scores.read.data} />}</Part>
      <Part title="From the Library">{uses.read.status === 'loading' ? <Coming label="Loading what came from the Library" /> : uses.read.status === 'failed' ? <NotRead what="What came from the Library" onRetry={uses.again} /> : <Uses of={uses.read.data} />}</Part>
    </div>
  )
}

/** "NEEDS_REVISION" as a word. */
const verdict = (v: string): string => capital(v.replace(/_/g, ' ').trim().toLowerCase())

function Scores({ of: { workflow, steps } }: { of: AuditScores }): ReactElement {
  const [open, setOpen] = useState(false)
  const { score, gate } = workflow
  const meter = (n: number, label: string): ReactElement => (
    <span className="k-row run-built">
      <Meter value={n} total={1} width={84} label={`${label}: ${n.toFixed(2)}`} tone={gate === null ? undefined : n >= gate ? 'ok' : 'warn'} />
      <span aria-hidden="true" className="k-num k-t13">{n.toFixed(2)}</span>
    </span>
  )
  return (
    <>
      {score === null ? (
        <p className="k-t13 k-m">The plan was not given a score.</p>
      ) : (
        <div className="k-row pj-score">
          <span className="k-t14">The plan</span>
          {meter(score, 'The plan')}
          {gate !== null && <span className="k-t13 k-m">{`${score < gate ? 'below' : 'above'} ${gate.toFixed(2)}, which it has to reach`}</span>}
        </div>
      )}
      {steps.length > 0 && (
        <>
          <button type="button" className="rs-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name="right" size={14} />
            {`Each workflow (${steps.length})`}
          </button>
          <Fold open={open}>
            <Table label="The score of each workflow" bare cols={[{ name: 'Workflow', width: 'minmax(0, 1fr)' }, { name: 'Score', width: '136px' }, { name: 'The Reviewer', width: '148px' }]}>
              {steps.map((s) => (
                <Row
                  key={s.ref}
                  cells={[
                    <div className="k-ell"><Wf tag={tagOf(s.ref)} name={s.name || ''} /></div>,
                    s.score === null ? <span className="k-t13 k-m">no score</span> : meter(s.score, `${tagOf(s.ref)} ${s.name}`),
                    s.verdict && <span className={`k-t13 ${s.verdictPassed === false ? 'k-bad' : 'k-m'}`}>{verdict(s.verdict)}</span>,
                  ]}
                />
              ))}
            </Table>
          </Fold>
        </>
      )}
    </>
  )
}

const DID: Readonly<Record<string, string>> = { created: 'made new', extended: 'extended', reused: 'reused', generic: 'the general one' }

function Uses({ of }: { of: readonly LibraryUse[] }): ReactElement {
  if (of.length === 0) return <p className="k-t13 k-m">It used nothing from the Library.</p>
  return (
    <ul className="pj-uses">
      {of.map((u, i) => (
        <li key={`${u.workflow}${u.section}${i}`}>
          <Link className="k-lk k-b5" to={libraryRoute({ tab: 'templates', entry: libraryEntry(u.template, u.version) })}>
            {u.template}
            {u.version && ` v${u.version}`}
          </Link>
          <span className="k-t13 k-m">{` ${[DID[u.action] ?? u.action, u.workflow && `for ${tagOf(u.workflow)}`].filter(Boolean).join(', ')}`}</span>
          {[u.reason, tooFewWords(u.tooFewFacts)].filter(Boolean).map((t) => (
            <p key={t} className="k-t13 k-m">{sentence(capital(t as string))}</p>
          ))}
        </li>
      ))}
    </ul>
  )
}
