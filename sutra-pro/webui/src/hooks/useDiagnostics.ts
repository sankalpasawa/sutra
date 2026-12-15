import { useEffect } from 'react'
import { fetchOverview, fetchRunDiagnostic } from '../api/diagnostics'
import type { Overview, RunDiagnostic } from '../api/diagnostics'
import { useLiveData, type LiveData } from './useSettings'

/** How often System overview and Agent diagnostics read the runs again while they are on screen (a running run keeps changing). */
export const DIAGNOSTICS_REFRESH_MS = 30_000

function useRefresh(reload: () => Promise<void>, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return
    const t = window.setInterval(() => {
      if (!document.hidden) void reload()
    }, DIAGNOSTICS_REFRESH_MS)
    return () => window.clearInterval(t)
  }, [reload, enabled])
}

/** Run health across every project (`GET /api/diagnostics/overview`). Reads only. */
export function useSystemOverview(): LiveData<Overview> {
  const live = useLiveData(fetchOverview)
  useRefresh(live.reload, true)
  return live
}

/** One run's diagnostic reading (`GET /api/diagnostics/run`); nothing is read until a team and run are chosen. Reads only. */
export function useRunDiagnostic(dept: string, run: string): LiveData<RunDiagnostic> {
  const live = useLiveData(() => (dept && run ? fetchRunDiagnostic(dept, run) : Promise.reject(new Error('no run chosen'))), `${dept}/${run}`)
  useRefresh(live.reload, Boolean(dept && run))
  return live
}
