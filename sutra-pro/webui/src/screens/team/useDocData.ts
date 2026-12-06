import { useEffect, useState } from 'react'
import { fetchDocRecord, fetchReceipts } from '../../api/teamDocs'
import type { DocRecord, Receipt } from '../../api/teamDocs'

/** The run's check receipts (`receipts.jsonl`), read once for a dept and run. null while they load and when they cannot be read (a file over
 *  2 MB is refused, a run may have none): the viewer then draws nothing from them. */
export function useReceipts(dept: string, run: string | undefined, enabled = true): Receipt[] | null {
  const [got, setGot] = useState<Receipt[] | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    setGot(null)
    void fetchReceipts(dept, run).then((r) => alive && setGot(r))
    return () => {
      alive = false
    }
  }, [dept, run, enabled])
  return got
}

/** One deliverable's record (`/api/record?art=`): who made its parts and how many audit items were met. null while it loads and when the run has
 *  no such deliverable. `art` null reads nothing (a file that is not a deliverable has no record). */
export function useDocRecord(dept: string, art: string | null, run: string | undefined): DocRecord | null {
  const [got, setGot] = useState<DocRecord | null>(null)
  useEffect(() => {
    setGot(null)
    if (art === null) return
    let alive = true
    void fetchDocRecord(dept, art, run).then((r) => alive && setGot(r))
    return () => {
      alive = false
    }
  }, [dept, art, run])
  return got
}
