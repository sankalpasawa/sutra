import type { ReactElement } from 'react'
import { Disclosure } from '../../components/ui/Disclosure'
import { Row, Table } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { Part } from '../../components/ui/settings'
import { modelName } from '../../lib/modelNames'
import { money, moneyCell, tokens } from '../../lib/money'
import { several } from '../../lib/words'
import { agentsOf } from './agents'
import type { Proof } from './advice'
import { agentKeyOf, jobsCount, jobsOf } from './jobs'
import type { Open } from './panels'
import { Fold, percent, Person } from './pieces'

import { total } from './runModel'
import type { Run } from './runModel'
import { isFlow, minutes, stepOf, tag, took, whose, whoIs } from './words'

const COLS = [
  { name: 'Agent', width: 'minmax(0,1fr)' },
  { name: 'Model', width: '92px' },
  { name: 'Calls', width: '48px', right: true },
  { name: 'Read', width: '60px', right: true },
  { name: 'Wrote', width: '56px', right: true },
  { name: 'Of tokens', width: '64px', right: true },
  { name: 'Cost', width: '60px', right: true },
  { name: 'Of cost', width: '56px', right: true },
  { name: 'At work', width: '80px', right: true },
  { name: 'Waited', width: '112px', right: true },
]
const DID = [{ name: 'Agent', width: '190px' }, { name: 'What it should do', width: 'minmax(0,1fr)' }, { name: 'What it did', width: 'minmax(0,1fr)' }]
const MODELS = [{ name: 'Model', width: 'minmax(0,1fr)' }, { name: 'Calls', width: '60px', right: true }, { name: 'Read', width: '76px', right: true }, { name: 'Wrote', width: '68px', right: true }, { name: 'Cost', width: '68px', right: true }, { name: 'Of the cost', width: '90px', right: true }]
const LARGEST = [{ name: 'Call', width: 'minmax(0,1fr)' }, { name: 'Read', width: '76px', right: true }, { name: 'Wrote', width: '68px', right: true }, { name: 'Took', width: '84px', right: true }, { name: 'Cost', width: '68px', right: true }]

/** "Chief of Staff" for a key of the links between agents; a builder is any of them. */
const linkName = (key: string): string => (key === 'W' ? 'the builders' : key === 'requester' ? 'you' : `the ${whoIs(whose(key), new Map()).name}`)

/** Whether each agent did what it is there for. */
function Jobs({ run, onOpen }: { run: Run; onOpen: (o: Open) => void }): ReactElement | null {
  const rows = jobsOf(run)
  if (rows.length === 0) return null
  return (
    <Part title="Did each agent do its job?" end={<span className="k-t13 k-m">{jobsCount(rows)}</span>}>
      <div className="st-table rr-jobs">
        <Table label="Did each agent do its job?" cols={DID}>
          {rows.map((r) => {
            const key = agentKeyOf(r, run)
            return (
              <Row
                key={r.key}
                onOpen={key === null ? undefined : () => onOpen({ kind: 'agent', key })}
                cells={[
                  <span key="n" className="k-b5"><Person who={{ name: r.name, face: r.key }} /></span>,
                  <span key="s" className="k-t13 k-m k-wrap">{r.does}</span>,
                  <span key="d" className="rr-did">
                    {r.mark && <Mark state={r.mark} size={16} label={{ done: 'yes', bad: 'no', off: 'not fully', next: 'not reached' }[r.mark as string]} />}
                    <span className="k-wrap">{r.did}</span>
                  </span>,
                ]}
              />
            )
          })}
        </Table>
      </div>
    </Part>
  )
}

export function AgentsTab({ run, on, show, onOpen }: { run: Run; on?: string; show?: Proof['show']; onOpen: (o: Open) => void }): ReactElement | null {
  const rows = agentsOf(run)
  const { d } = run
  if (rows.length === 0) return null
  const links = Object.entries(d.links).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  const largest = [...d.model_calls].filter((c) => c.tokens_in !== null).sort((a, b) => b.tokens_in! - a.tokens_in!).slice(0, 10)
  const m = (s: string | null | false): ReactElement | false => s !== null && s !== false && <span className="k-m">{s}</span>
  const atWork = total(rows.map((a) => a.seconds))
  const { tokens_in: read, tokens_out: wrote, usd } = d.totals
  const all = total([read, wrote])
  return (
    <>
      <div className="st-table rr-agents">
        <Table label="Agents" cols={COLS}>
          {rows.map((a) => (
            <Row
              key={a.key}
              on={on === a.key}
              onOpen={() => onOpen({ kind: 'agent', key: a.key })}
              cells={[
                <span key="n" className="k-b5">
                  <Person who={a.who} />
                </span>,
                <span key="m" className="k-t13 k-m k-ell rr-block" title={a.models}>
                  {a.models}
                </span>,
                a.calls.length,
                m(a.read !== null && tokens(a.read)),
                m(a.wrote !== null && tokens(a.wrote)),
                m(percent(total([a.read, a.wrote]), all)),
                a.usd !== null && moneyCell(a.usd),
                m(percent(a.usd, usd)),
                m(a.seconds !== null && minutes(a.seconds)),
                a.waited !== null && <span className={a.waited >= 60 ? 'k-ask' : 'k-m'}>{a.waited >= 60 ? `waited ${minutes(a.waited)}` : 'did not wait'}</span>,
              ]}
            />
          ))}
          <div className="rr-sum" role="rowgroup">
            <Row cells={['Together', '', d.model_calls.length, read !== null && tokens(read), wrote !== null && tokens(wrote), '', usd !== null && moneyCell(usd), '', atWork !== null && minutes(atWork), '']} />
          </div>
        </Table>
        <p className="k-t13 k-m rr-below">Read and wrote are counted in tokens{read !== null && wrote !== null && all ? `: ${percent(read, all)} of them were read and ${percent(wrote, all)} written` : ''}. Press a row to read what the agent and the app said to each other.{d.totals.set_aside_usd ? ` ${money(d.totals.set_aside_usd)} of the cost was set aside for calls that were cut off, so it stands in no row.` : ''}</p>
      </div>
      <Jobs run={run} onOpen={onOpen} />
      <div className="rr-folds">
        <Disclosure title="By model" meta={String(d.models.length)} className="rr-fold">
          <Table label="By model" cols={MODELS}>
            {d.models.map((x) => (
              <Row key={x.model} cells={[`${modelName(x.model)}${x.incomplete ? `, ${several(x.incomplete, 'call')} did not finish` : ''}`, x.calls, x.tokens_in !== null && tokens(x.tokens_in), x.tokens_out !== null && tokens(x.tokens_out), x.usd !== null && moneyCell(x.usd), x.share_of_cost_pct !== null && `${Math.round(x.share_of_cost_pct)}%`]} />
            ))}
          </Table>
        </Disclosure>
        {largest.length > 0 && (
          <Fold on={show === 'largest'} title="The calls that read the most">
            <Table label="The calls that read the most" cols={LARGEST}>
              {largest.map((c) => (
                <Row key={c.n} cells={[<span key="n" className="k-ell rr-block">{`${whoIs(whose(c.fn), run.builders).name}, ${isFlow(c.fn) ? tag(c.fn) : stepOf(c).toLowerCase()}`}</span>, tokens(c.tokens_in!), c.tokens_out !== null && tokens(c.tokens_out), c.seconds !== null && took(c.seconds), c.usd !== null && moneyCell(c.usd)]} />
              ))}
            </Table>
          </Fold>
        )}
        {links.length > 0 && (
          <Disclosure title="Who handed work to whom" className="rr-fold">
            <ul className="rr-files">
              {links.map(([k, n]) => {
                const [from, to] = k.split('->') as [string, string]
                return (
                  <li key={k}>
                    <span>{`${linkName(from).replace(/^the b/, 'The b').replace(/^the /, 'The ')} to ${linkName(to)}`}</span>
                    <span className="k-t13 k-m k-num">{several(n, 'time')}</span>
                  </li>
                )
              })}
            </ul>
          </Disclosure>
        )}
      </div>
    </>
  )
}
export const agentCount = (run: Run): number => agentsOf(run).filter((a) => a.key !== 'app').length
