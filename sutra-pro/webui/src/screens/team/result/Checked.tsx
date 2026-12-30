import type { ReactElement, ReactNode } from 'react'
import { fetchAgentCounters } from '../../../api/agentCounters'
import { fetchDecisions } from '../../../api/runPanels'
import { fetchReceipts, fetchRunSummary, fixesOf } from '../../../api/teamDocs'
import { Button } from '../../../components/ui/Button'
import { Face } from '../../../components/ui/Face'
import { Mark } from '../../../components/ui/Mark'
import { KeyValue, Row, Table, Title } from '../../../components/ui/lists'
import { JOB } from '../../../lib/faces'
import { useRun } from '../RunContext'
import { promisesOf } from '../run/promises'
import { checksIn } from '../run/standing'
import { useRead } from '../../../hooks/useRead'
import { stampOf } from '../side/words'
import { capital, sentence, several } from '../../../lib/words'

const COLS = [
  { name: 'What you asked for', width: 'minmax(0, 1.05fr)' },
  { name: 'How it was proved', width: 'minmax(0, 1.35fr)' },
  { name: 'By', width: '112px' },
]

/** How each promise was proved, and what the checks brought up on the way. */
export function Checked({ back, onBack }: { back: string; onBack: () => void }): ReactElement {
  const { deptId, run, state, nest, go } = useRun()
  const { read } = useRead(async () => {
    const [receipts, decided, summary, rounds] = await Promise.all([fetchReceipts(deptId, run, run ?? state.runId), fetchDecisions(deptId, run).catch(() => []), fetchRunSummary(deptId, run), fetchAgentCounters(deptId, run).then((c) => c.audit.rounds, () => null)])
    if (summary) summary.audits = rounds ? summary.audits.slice(-rounds) : [] // the summary names the rounds of the run before as well
    return { fixes: receipts ? fixesOf(receipts) : [], decided, summary }
  }, `${deptId}|${run ?? ''}|${stampOf(state)}`)
  const promises = promisesOf(state), judged = promises.filter((p) => p.word !== ''), not = promises.filter((p) => p.word === '')
  const checks = nest ? checksIn(nest) : { passed: 0, run: 0 }
  const more = read.status === 'ready' ? read.data : null
  const end = more?.summary
  return (
    <div className="rr-checked">
      <div className="k-row">
        <Button look="ghost" icon="back" autoFocus onClick={onBack}>
          {back}
        </Button>
        <span className="k-gr" />
        <span className="k-t13 k-m">{checks.run && judged.length ? 'Checked twice: by its builder, then by the Reviewer.' : checks.run ? 'Checked by its builders. The Reviewer has not judged it.' : judged.length ? 'Checked by the Reviewer.' : ''}</span>
      </div>
      <Table label="What you asked for, and how it was proved" cols={COLS}>
        {promises.map((p, i) => (
          <Row
            key={i}
            cells={[
              <span className="rr-what">
                <Mark state={p.state} size={16} label={p.word || 'not judged'} />
                <span>{p.text}</span>
              </span>,
              <span className="rr-how-text">{[/^(met,|could)/.test(p.word) && sentence(capital(p.word)), p.note ? sentence(p.note) : p.word ? 'The Reviewer wrote nothing down.' : 'Nobody has judged it.'].filter(Boolean).join(' ')}</span>,
              p.word !== '' && (
                <span className="k-row k-t13 k-m rr-by">
                  <Face kind="audit" size={18} />
                  {JOB.audit}
                </span>
              ),
            ]}
          />
        ))}
      </Table>
      <div className="rr-cards">
        {more && more.fixes.length > 0 && (
          <Card title="Found and fixed on the way" n={more.fixes.length}>
            {more.fixes.map((f, i) => (
              <button key={i} type="button" className="k-lk" onClick={() => go({ side: 'workflow', of: f.workflow })}>
                {sentence(f.check)}
              </button>
            ))}
          </Card>
        )}
        {more && more.decided.length > 0 && (
          <Card title="The team decided for you" n={more.decided.length}>
            {more.decided.slice(0, 3).map((d) => (
              <p key={d.id}>{sentence(d.text)}</p>
            ))}
            <button type="button" className="k-lk blue" onClick={() => go({ side: 'decisions' })}>
              {more.decided.length === 1 ? 'See it' : 'See each one'}
            </button>
          </Card>
        )}
        {not.length > 0 && judged.length > 0 && (
          <Card title="Not checked" n={not.length}>
            {not.map((p, i) => (
              <p key={i}>{sentence(p.text)}</p>
            ))}
          </Card>
        )}
        {end && (end.checks?.couldNotRun || end.conditions || end.audits.length > 0) && (
          <Card title="In numbers">
            <KeyValue
              rows={[
                !!end.checks?.couldNotRun && ['Checks', `${end.checks.couldNotRun} could not run`],
                end.conditions && ['Conditions', `${end.conditions.met} of ${end.conditions.total} met`],
                end.audits.length > 0 && ['Reviews', `${several(end.audits.length, 'round')}, ${end.audits.at(-1)!.allPass ? 'the last one passed all' : 'the last one sent work back'}`],
                end.versions > 0 && ['Versions', String(end.versions)],
              ]}
            />
          </Card>
        )}
      </div>
    </div>
  )
}

const Card = ({ title, n, children }: { title: string; n?: number; children: ReactNode }): ReactElement => (
  <section className="k-cd rr-card">
    <Title n={n}>{title}</Title>
    {children}
  </section>
)
