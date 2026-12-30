import '../styles/reports.css'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { REPORT_TABS } from '../lib/routes'
import type { ReportTab } from '../lib/routes'
import { ReportPage } from './reports/ReportPage'
import { ReportsPage } from './reports/ReportsPage'

/** Links that were made before the six views: `view=agent`, or the name of one of the old tabs. */
const EARLIER: Record<string, ReportTab> = {
  agent: 'record',
  activity: 'record',
  intelligence: 'work',
  plan: 'work',
  checks: 'work',
  files: 'work',
  'cost-time': 'time',
  tokens: 'agents',
}

/** `/settings/diagnostics`: every run, or with `run=` the report of one (`tab=`, and `with=` for the run beside it). */
export function ReportsScreen(): ReactElement {
  const [params] = useSearchParams()
  const task = params.get('run')
  if (!task) return <ReportsPage />
  const asked = params.get('tab') ?? params.get('view') ?? ''
  const tab = REPORT_TABS.find((t) => t === asked) ?? EARLIER[asked] ?? 'summary'
  return <ReportPage key={task} task={task} tab={tab} beside={params.get('with')} />
}
