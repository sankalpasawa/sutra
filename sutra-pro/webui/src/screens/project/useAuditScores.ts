import { useEffect, useState } from 'react'
import { fetchAuditScores } from '../../api/auditScores'
import type { AuditScores } from '../../api/auditScores'

export type ScoresRead = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: AuditScores }

/** One GET of what the judge and Audit scored for a team's run (`GET /api/audit-scores`; the current run when `run` is left out), read again when the
 *  team or the run changes. A refusal is said, never an empty body: nothing is drawn from a read that failed. */
export function useAuditScores(dept: string, run?: string): ScoresRead {
  const [read, setRead] = useState<ScoresRead>({ status: 'loading' })
  useEffect(() => {
    let alive = true
    setRead({ status: 'loading' })
    fetchAuditScores(dept, run).then(
      (data) => alive && setRead({ status: 'ready', data }),
      (e: unknown) => alive && setRead({ status: 'error', message: e instanceof Error && e.message ? e.message : 'The scores could not be read.' }),
    )
    return () => {
      alive = false
    }
  }, [dept, run])
  return read
}
