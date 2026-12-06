import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchFileList } from '../../api/teamResult'
import type { DocRow, RunFile } from '../../api/teamResult'
import { FileView } from './FileView'
import { WORDS } from './result'
import '../../styles/team-result.css'

type Read = { status: 'loading' } | { status: 'ready'; row: RunFile | null } | { status: 'failed' }

/** One design document (PRD, HLD, LLD ...) as a tab of its own: the document opened in the viewer, with its bar and header. The file's own row
 *  (its version, when it was written, the workflows that made it) comes from `GET /api/artifacts`; if that read fails the document is still
 *  shown, with only what its Documents row says. */
export function DocTab({ dept, run, doc, live }: { dept: string; run: string | undefined; doc: DocRow; live: boolean }): ReactElement {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  // read again when the run stops being live: the version the run kept is there by then
  useEffect(() => {
    let alive = true
    fetchFileList(dept, run).then(
      (files) => alive && setRead({ status: 'ready', row: files.deliverables.find((r) => r.file === doc.docFile) ?? null }),
      () => alive && setRead((prev) => (prev.status === 'ready' ? prev : { status: 'failed' })),
    )
    return () => {
      alive = false
    }
  }, [dept, run, live, doc.docFile])
  if (read.status === 'loading') {
    return (
      <p className="team-none" role="status">
        {WORDS.opening}
      </p>
    )
  }
  const row = read.status === 'ready' ? read.row : null
  return <FileView key={`${doc.id}|${run ?? ''}`} dept={dept} run={run} file={doc.docFile} row={row} doc={doc} deliverable={row !== null} />
}
