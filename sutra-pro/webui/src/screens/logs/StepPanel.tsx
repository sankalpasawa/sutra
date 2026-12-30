import type { ReactElement } from 'react'
import { fetchStep, MAX_TRIES, money } from '../../api/logs'
import type { AtomLogEntry, Step } from '../../api/logs'
import { LinkButton } from '../../components/ui/Button'
import { KeyValue } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { SidePanel } from '../../components/ui/Page'
import { useLiveData } from '../../hooks/useSettings'
import { faceOf, isJob, JOB } from '../../lib/faces'
import { isTeamId, rawRoute, teamRoute } from '../../lib/routes'
import { howLong } from '../../lib/when'
import { modelName } from '../settings/usage/usageWords'
import { byOf, checkSays, checkWords, placeOf, resultOf, timeOf } from './workLog'

const ORDER = ['', 'the first try', 'the second try', 'the third try']

/** The checks of the step, one by one, with what each of them found. */
function Checks({ step }: { step: Step }): ReactElement | null {
  if (step.checks.length === 0) return null
  const ran = step.checks.filter((c) => c.met !== null)
  return (
    <section className="wl-part" aria-label="The checks">
      <h3 className="k-t13">
        The checks <span className="k-m k-num">{`${ran.filter((c) => c.met).length} of ${step.checks.length} passed`}</span>
      </h3>
      <ul className="wl-checks">
        {step.checks.map((c, i) => (
          <li key={i}>
            <Mark state={c.met === null ? 'off' : c.met ? 'done' : 'bad'} size={15} label={c.met === null ? 'did not run' : c.met ? 'passed' : 'did not pass'} />
            <span className="k-gr k-wrap">
              {checkSays(c.method)}
              {c.met === false && c.evidence && <span className="k-t13 k-m k-wrap">{c.evidence}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** One step of the work log in the right column: what was to be done, what the check found, and who did it with what. */
export function StepPanel({ row, project, onClose }: { row: AtomLogEntry; project: string; onClose: () => void }): ReactElement {
  const { state } = useLiveData(() => fetchStep(row.atomId), row.atomId)
  const step = state.status === 'ready' ? state.data : null
  const { run, workflow } = placeOf(row.atomId)
  const result = resultOf(row.status)
  const team = isTeamId(row.departmentId) ? row.departmentId : null
  const owner = step?.owner && isJob(step.owner) ? JOB[step.owner] : step?.owner && faceOf(step.owner) === undefined ? step.owner : byOf(row.nodeId, workflow)
  const place = [workflow ?? '', timeOf(row), ORDER[row.attempt ?? 0] ?? ''].filter(Boolean).join(', ')
  return (
    <SidePanel label={`Step ${row.seq}`} title={`Step ${row.seq}`} sign={<Mark state={result.mark} size={18} label={result.word} />} onClose={onClose}>
      <div>
        <h2 className="k-t16 k-wrap">{row.goal || 'No words were kept for it'}</h2>
        <p className="k-t13 k-m">{place}</p>
      </div>
      {row.status !== 'closed' && (
        <section className="k-cd wl-found" aria-label="What was found">
          <h3 className="k-t13">{row.status === 'verify_failed' ? 'What the check found' : 'Why it ended'}</h3>
          <p className="k-t14 k-wrap">{row.reason || `No reason was kept. It means: ${result.means}.`}</p>
        </section>
      )}
      {step && <Checks step={step} />}
      <section className="wl-part" aria-label="Facts">
        <h3 className="k-t13">Facts</h3>
        <KeyValue
          width={84}
          rows={[
            ['By', `${owner}${row.model ? `, with ${modelName(row.model)}${row.effort ? `, ${row.effort} effort` : ''}` : ''}`],
            row.departmentId !== null && ['Project', project],
            row.check !== null && ['Check', checkWords(row.check)],
            row.attempt !== null && row.attempt > 0 && ['Try', `${row.attempt} of at most ${MAX_TRIES}`],
            step !== null && step.tookS !== null && ['Took', [howLong(step.tookS), step.calls > 0 ? `${step.calls} ${step.calls === 1 ? 'call' : 'calls'}` : '', step.usd !== null ? money(step.usd) : ''].filter(Boolean).join(', ')],
            row.touches.length > 0 && ['Files', row.touches.join(', ')],
            row.relevance !== null && ['Why it counts', row.relevance],
            ['Kept as', <code key="k" className="st-code">{`${row.atomId}, ${row.status}`}</code>],
          ]}
        />
      </section>
      {team && (
        <div className="k-row wl-go">
          <LinkButton to={teamRoute(team, { run: run ?? undefined })}>{run ? 'Open the run' : 'Open the project'}</LinkButton>
          <LinkButton look="ghost" icon="code" to={rawRoute({ team, run: run ?? undefined })}>
            What was said
          </LinkButton>
        </div>
      )}
    </SidePanel>
  )
}
