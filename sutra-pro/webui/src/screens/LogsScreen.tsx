import type { ReactElement } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { HealthPage } from './logs/HealthPage'
import { WorkLogPage } from './logs/WorkLogPage'

/** The logs: the work log, and with `?tab=health` the health of the app. The usage lives with its limits in Settings, and the file for support is on Health; their old addresses lead there. */
export function LogsScreen(): ReactElement {
  const tab = useSearchParams()[0].get('tab')
  if (tab === 'usage') return <Navigate to="/settings?group=usage" replace />
  return tab === 'health' || tab === 'diagnostics' ? <HealthPage /> : <WorkLogPage />
}
