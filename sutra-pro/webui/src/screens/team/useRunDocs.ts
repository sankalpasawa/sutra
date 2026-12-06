import { useEffect, useState } from 'react'
import { fetchRunSummary } from '../../api/teamDocs'
import type { RunDigest } from '../../api/teamDocs'
import { fetchGroups } from '../../api/teamResult'
import type { DocRow, GroupsRead } from '../../api/teamResult'

export type RunDocs = { status: 'loading' } | { status: 'ready'; groups: GroupsRead | null; digest: RunDigest | null }

/** What the centre tabs need to know about the run's documents, read once for all of them: the Documents group of `/api/artifacts/groups`
 *  (the Result tab's record of a real run, the document tabs) and, when the run is not running, how it ended (`summary.json`: the Digest tab).
 *  Read again when the run stops being live: its summary is written then. A read that fails is `null`: no tab for it, nothing invented. */
export function useRunDocs(dept: string, run: string | undefined, live: boolean): RunDocs {
  const [read, setRead] = useState<RunDocs>({ status: 'loading' })
  useEffect(() => {
    let alive = true
    ;(async () => {
      const [groups, digest] = await Promise.all([fetchGroups(dept, run).catch(() => null), live ? null : fetchRunSummary(dept, run)])
      if (alive) setRead({ status: 'ready', groups, digest })
    })()
    return () => {
      alive = false
    }
  }, [dept, run, live])
  return read
}

/** The tab key of a design document. */
export const docTabKey = (id: string): `doc-${string}` => `doc-${id}`

/** The documents that get a tab of their own: a row with a document file the run wrote (a folder of built files has none). */
export const documentRows = (docs: readonly DocRow[]): DocRow[] => docs.filter((d) => d.docFile !== '')
