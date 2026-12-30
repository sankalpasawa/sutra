import '../../../styles/settings-usage.css'
import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { USAGE_PERIODS, usageLinks } from '../../../api/logs'
import type { UsagePeriod, UsageReport } from '../../../api/logs'
import { continueGuard, guardWords, parseHold, parseLimit, saveGuard, saveHold, saveMonthlyLimit } from '../../../api/limits'
import { failureWords } from '../../../api/settings'
import type { LimitsState } from '../../../api/limits'
import { Button } from '../../../components/ui/Button'
import { Meter, Seg, Select, Switch } from '../../../components/ui/controls'
import { KeyValue } from '../../../components/ui/lists'
import { Failed, Waiting } from '../../../components/ui/States'
import { useUsage } from '../../../hooks/useLogs'
import type { Usage } from '../../../hooks/useLogs'
import { readFailed, useFailed, useLimits, useWriter } from '../../../hooks/useSettings'
import type { LiveData } from '../../../hooks/useSettings'
import { headOf, Part, problemOf, Ready, Said, Setting, ShortBox } from '../../../components/ui/settings'
import { SettingsFrame } from '../../../components/ui/SettingsFrame'
import { Bars, Columns } from './charts'
import { UsageMore } from './UsageMore'
import { money, moneyLimit, tokenWords } from '../../../lib/money'
import { agentName, BY, columnsOf, paceWords, sharesOf, usageHead } from './usageWords'
import type { By } from './usageWords'

const PERIODS = USAGE_PERIODS.map((p) => ({ value: p.key, label: p.label }))
const IN: Record<UsagePeriod, string> = { today: 'today', '7d': 'in the last 7 days', month: 'this month', all: 'yet' }

function Dearest({ report }: { report: UsageReport }): ReactElement | null {
  const a = report.atoms[0]
  if (!a || a.usd === null) return null
  const team = report.teams.find((t) => t.key === a.dept)?.name
  const { team: to } = usageLinks(a)
  const words = `${money(a.usd)}, ${agentName(a.fn)}${team ? ` of ${team}` : ''}`
  return to ? (
    <Link to={to} className="k-lk">
      {words}
    </Link>
  ) : (
    <>{words}</>
  )
}

function Report({ usage }: { usage: Usage }): ReactElement {
  const [by, setBy] = useState<By>('project')
  const { report } = usage
  if (!report) return usage.status === 'error' ? <Failed left title="The usage could not be read." error={usage.error} onRetry={readFailed} /> : <Waiting label="Reading the usage" />
  const shares = sharesOf(report, by)
  const { totals } = report
  return (
    <>
      <Part title="Each day" end={<Seg small label="Which days" options={PERIODS} value={usage.period} onChange={usage.setPeriod} />}>
        {usage.error !== null && (
          <p className="k-t13 k-bad" role="alert">
            The newest numbers could not be read. These are from before.
          </p>
        )}
        {totals.calls === 0 ? <p className="us-none k-t14 k-m">No call {IN[report.period]}.</p> : <Columns columns={columnsOf(report)} label={`What the calls cost ${IN[report.period]}, in dollars at API prices`} />}
      </Part>
      {totals.calls > 0 && (
        <>
          <div className="st-two">
            <Part title="Where it went" end={<Select small width={148} label="Group by" options={BY} value={by} onChange={setBy} />}>
              <Bars rows={shares} label={`Cost ${BY.find((b) => b.value === by)?.label ?? ''}`} />
            </Part>
            <Part title="In numbers">
              <KeyValue
                width={116}
                rows={[
                  ['Calls', totals.calls.toLocaleString('en-US')],
                  ['Words read', tokenWords(totals.tokensIn)],
                  ['Words written', tokenWords(totals.tokensOut)],
                  report.atoms[0]?.usd != null && ['Dearest step', <Dearest key="d" report={report} />],
                  totals.unpriced > 0 && ['Without a price', `${totals.unpriced.toLocaleString('en-US')} ${totals.unpriced === 1 ? 'call' : 'calls'}`],
                ]}
              />
            </Part>
          </div>
          <UsageMore report={report} />
        </>
      )}
    </>
  )
}

function Limits({ limits, usage }: { limits: LiveData<LimitsState>; usage: Usage }): ReactElement {
  const w = useWriter()
  const [bad, setBad] = useState(0) // a save that failed brings the old number back
  const saveLimit = async (raw: string): Promise<void> => {
    const { ok, value, error } = parseLimit(raw)
    if (!ok) return w.say('error', error, 'limit')
    const went = await w.run(
      () => saveMonthlyLimit(value),
      (s) => {
        limits.replace(s)
        return value === null ? 'Saved. There is no limit now.' : `Saved. New work stops at ${moneyLimit(value)} a month.`
      },
      (err) => failureWords(err, 'It could not be saved, so the old limit holds. Try again.', { 422: 'That was refused, so the old limit holds. Write dollars, up to $100,000.' }),
      'limit',
    )
    if (!went) setBad((n) => n + 1)
  }
  const guard = (op: () => Promise<LimitsState>, said: string): void => {
    void w.run(
      op,
      (s) => {
        limits.replace(s)
        return said
      },
      (err) => failureWords(err, 'That did not go through, so nothing changed. Try again.'),
      'guard',
    )
  }
  const saveMark = (raw: string): void => {
    const percent = parseHold(raw)
    if (percent === null) return w.say('error', 'Write a whole number from 1 to 100.', 'guard')
    guard(() => saveHold(percent), `Saved. New runs wait at ${percent}% of a plan window.`)
  }
  return (
    <Part title="Limits">
      <Ready state={limits.state} what="the limits" rows={3}>
        {(l) => (
          <div className="st-rows">
            <Setting label="Stop new work at" hint={`Work that has begun may finish. Leave it empty for no limit.${l.spend.unpricedCalls > 0 ? ' Calls without a price are not counted.' : ''}`} error={problemOf(w.note, 'limit')}>
              <span className="st-end">
                {l.spend.limit !== null && (
                  <Button look="ghost" disabled={w.busy} onClick={() => void saveLimit('')}>
                    No limit
                  </Button>
                )}
                <ShortBox key={bad} label="Dollars a month" before="$" unit="dollars a month" width={84} placeholder="none" invalid={problemOf(w.note, 'limit') !== undefined} disabled={w.busy} value={l.spend.limit === null ? '' : l.spend.limit.toLocaleString('en-US')} onCommit={(v) => void saveLimit(v)} />
              </span>
            </Setting>
            <Setting label="Keep some of the plan for you" hint={`New runs wait when a plan window is used up to this point.${l.guard.hold > 70 ? ' You hear about it from 70% on.' : ''} ${guardWords(l.guard)}`} error={problemOf(w.note, 'guard')}>
              <span className="st-end">
                {l.guard.holding && (
                  <Button look="primary" disabled={w.busy} onClick={() => guard(continueGuard, 'New runs go on until the plan starts again.')}>
                    Continue
                  </Button>
                )}
                {l.guard.enabled && <ShortBox label="Percent of a plan window" unit="%" width={56} invalid={problemOf(w.note, 'guard') !== undefined} disabled={w.busy} value={String(l.guard.hold)} onCommit={saveMark} />}
                <Switch quiet label="Keep some of the plan for you" checked={l.guard.enabled} disabled={w.busy} onChange={(on) => guard(() => saveGuard(on), on ? 'Saved. New runs wait when the plan is nearly used up.' : 'Saved. Nothing waits for the plan.')} />
              </span>
            </Setting>
            <Setting label="Count test calls too" hint="The calls of the built-in demo. Only this page counts them, never the limit.">
              <Switch quiet label="Count test calls too" checked={usage.includeStub} onChange={usage.setIncludeStub} />
            </Setting>
          </div>
        )}
      </Ready>
      <Said note={w.note} />
    </Part>
  )
}

/** Settings, Usage and limits: what this month cost against its limit, where it went, and what holds new work back. */
export function UsagePage(): ReactElement {
  const usage = useUsage()
  const limits = useLimits()
  useFailed(usage.error !== null, usage.reload)
  const spend = limits.state.status === 'ready' ? limits.state.data.spend : null
  const { report } = usage
  const { reload } = limits
  useEffect(() => {
    if (report) void reload() // the month above and the numbers below it are of the same moment
  }, [report, reload])
  return (
    <SettingsFrame
      on="Usage and limits"
      size="wide"
      {...headOf(limits.state, 'The month could not be read.', usageHead)}
      actions={
        <Button
          look="ghost"
          icon="refresh"
          onClick={() => {
            usage.reload()
            void reload()
          }}
        >
          Refresh
        </Button>
      }
    >
      {spend && (
        <div className="us-month">
          {spend.limit !== null && <Meter value={spend.spent} total={spend.limit} tone={spend.level === 'over' ? 'bad' : spend.level === 'warn' ? 'warn' : undefined} label={`${Math.round((spend.pct ?? 0) * 100)}% of the limit of the month`} />}
          <p className="k-t13 k-m">{paceWords(spend)}</p>
        </div>
      )}
      <Report usage={usage} />
      <Limits limits={limits} usage={usage} />
    </SettingsFrame>
  )
}
