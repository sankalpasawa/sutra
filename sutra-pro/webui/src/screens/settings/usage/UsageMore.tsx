import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { fetchUsage } from '../../../api/live'
import { purposeName, usageLinks } from '../../../api/logs'
import type { UsageReport } from '../../../api/logs'
import { Disclosure } from '../../../components/ui/Disclosure'
import { Row, Table } from '../../../components/ui/lists'
import { useLiveData, useTeams } from '../../../hooks/useSettings'
import { modelName } from '../../../lib/modelNames'
import { moneyCell, tokens } from '../../../lib/money'
import { howLong, when } from '../../../lib/when'
import { Ready } from '../../../components/ui/settings'
import { agentName } from './usageWords'

const STEPS = [
  { name: 'Step of', width: 'minmax(0,1fr)' },
  { name: 'Calls', width: '64px', right: true },
  { name: 'Cost', width: '88px', right: true },
  { name: '', width: '96px', right: true },
]
const CALLS = [
  { name: 'When', width: '128px' },
  { name: 'For', width: 'minmax(0,1fr)' },
  { name: 'Model', width: '120px' },
  { name: 'Tokens', width: '88px', right: true },
  { name: 'Took', width: '80px', right: true },
  { name: 'Cost', width: '88px', right: true },
]

/** The newest calls. A call for no project says what it was for instead. */
function Newest({ names }: { names: ReadonlyMap<string, string> }): ReactElement {
  const { state } = useLiveData(fetchUsage)
  const teams = useTeams().state
  const nameOf = (id: string): string => names.get(id) ?? (teams.status === 'ready' ? teams.data.find((t) => t.id === id)?.name : undefined) ?? id
  return (
    <Ready state={state} what="the newest calls">
      {(u) =>
        u.rows.length === 0 ? (
          <p className="k-t14 k-m">No call yet.</p>
        ) : (
          <>
            <Table label="The newest calls" cols={CALLS}>
              {u.rows.map((r, i) => (
                <Row key={i} cells={[when(r.at), r.dept ? nameOf(r.dept) : purposeName(r.purpose ?? ''), modelName(r.model ?? ''), tokens((r.tokensIn ?? 0) + (r.tokensOut ?? 0)), r.seconds === undefined ? '' : howLong(r.seconds), r.usd == null ? 'no price' : moneyCell(r.usd)]} />
              ))}
            </Table>
            {u.totals.calls > u.rows.length && (
              <p className="k-t13 k-m">
                The newest {u.rows.length} of {u.totals.calls.toLocaleString('en-US')}.
              </p>
            )}
          </>
        )
      }
    </Ready>
  )
}

/** What is asked for now and then: the steps that cost most in these days, and the newest calls one by one. Both stay closed, and the calls are read when they are opened. */
export function UsageMore({ report }: { report: UsageReport }): ReactElement {
  const names = new Map(report.teams.map((t) => [t.key, t.name]))
  return (
    <div className="us-more">
      {report.atoms.length > 0 && (
        <Disclosure title="The steps that cost most">
          <Table label="The steps that cost most" cols={STEPS}>
            {report.atoms.map((a) => {
              const { team, node } = usageLinks(a)
              const name = `${agentName(a.fn)}${a.dept ? `, ${names.get(a.dept) ?? a.dept}` : ''}`
              return (
                <Row
                  key={a.atomId}
                  cells={[
                    team ? (
                      <Link to={team} className="k-lk">
                        {name}
                      </Link>
                    ) : (
                      name
                    ),
                    a.calls,
                    a.usd === null ? 'no price' : moneyCell(a.usd),
                    node && (
                      <Link to={node} className="k-lk">
                        The agent
                      </Link>
                    ),
                  ]}
                />
              )
            })}
          </Table>
        </Disclosure>
      )}
      <Disclosure title="The newest calls">
        <Newest names={names} />
      </Disclosure>
    </div>
  )
}
