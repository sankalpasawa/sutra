import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchFileList } from '../../api/teamResult'
import type { FileList, RunFile } from '../../api/teamResult'
import { Disclosure } from '../../components/ui/Disclosure'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { FileView } from './FileView'
import { baseName, plural, WORDS } from './result'
import '../../styles/team-result.css'

const FORM_MARK: Record<string, string> = { page: '▣', doc: '¶', image: '◩', data: '{ }' }

type Read = { status: 'loading' } | { status: 'ready'; files: FileList } | { status: 'failed' }

/** The run's files as `GET /api/artifacts` lists them: a page of rows at a time. */
function FileRows({ rows, label, onOpen }: { rows: RunFile[]; label: string; onOpen: (f: RunFile) => void }): ReactElement {
  const pager = usePagedList({ total: rows.length, defaultSize: 12 })
  return (
    <>
      <ul className="tr-files">
        {pageSlice(rows, pager).map((f) => (
          <li key={f.file}>
            <button type="button" className="tr-filerow" onClick={() => onOpen(f)}>
              <span className="tr-form" aria-hidden="true">
                {FORM_MARK[f.form] ?? '◇'}
              </span>
              <span className="tr-filetext">
                <b className="trunc">{f.name}</b>
                <small className="trunc team-mono">{baseName(f.file)}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Pagination list={pager} label={label} />
    </>
  )
}

/** The Files tab: what the team made and the run's records, each opened in the viewer for its kind. Everything is read from the engine's own
 *  routes (`/api/artifacts`, then `/api/artifact` or `/view` for one file). */
export function FilesTab({ dept, run, live }: { dept: string; run: string | undefined; live: boolean }): ReactElement {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  const [open, setOpen] = useState<string | null>(null)

  // read again when the run stops being live: the files it made are listed by then
  useEffect(() => {
    let alive = true
    fetchFileList(dept, run).then(
      (files) => alive && setRead({ status: 'ready', files }),
      () => alive && setRead((prev) => (prev.status === 'ready' ? prev : { status: 'failed' })),
    )
    return () => {
      alive = false
    }
  }, [dept, run, live])

  if (read.status === 'loading') {
    return (
      <p className="team-none" role="status">
        {WORDS.opening}
      </p>
    )
  }
  if (read.status === 'failed') {
    return (
      <p className="team-none" role="alert">
        The files could not be read. Try again in a moment.
      </p>
    )
  }
  const { deliverables, records } = read.files
  if (open !== null) return <FileView dept={dept} run={run} file={open} onBack={() => setOpen(null)} />
  if (!deliverables.length && !records.length) return <p className="team-none">{WORDS.noFiles}</p>
  return (
    <div className="tr-list">
      {deliverables.length > 0 && (
        <section aria-labelledby="tr-made-h">
          <h3 id="tr-made-h" className="team-kicker" data-paged-heading tabIndex={-1}>
            What the team made
          </h3>
          <FileRows rows={deliverables} label="Files" onOpen={(f) => setOpen(f.file)} />
        </section>
      )}
      {records.length > 0 && (
        <Disclosure title="Proof and records" meta={plural(records.length, 'file')}>
          <FileRows rows={records} label="Records" onOpen={(f) => setOpen(f.file)} />
        </Disclosure>
      )}
    </div>
  )
}
