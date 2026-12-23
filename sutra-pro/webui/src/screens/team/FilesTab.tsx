import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { fetchFileList } from '../../api/teamResult'
import type { DocRow, FileList, RunFile } from '../../api/teamResult'
import { testsLine, testsOf } from '../../api/teamDocs'
import { Disclosure } from '../../components/ui/Disclosure'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { FileView } from './FileView'
import { TestsView } from './TestsView'
import { useReceipts } from './useDocData'
import { baseName, plural, WORDS } from './result'
import '../../styles/team-result.css'

const FORM_MARK: Record<string, string> = { page: '▣', doc: '¶', image: '◩', data: '{ }' }

type Read = { status: 'loading' } | { status: 'ready'; files: FileList } | { status: 'failed' }
type Open = { kind: 'file'; row: RunFile; deliverable: boolean } | { kind: 'tests' }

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

/** The Files tab: what the team made and the run's records, each opened in the viewer for its kind, and, when the run recorded test runs, the
 *  Tests view. Everything is read from the engine's own routes (`/api/artifacts`, then `/api/artifact` or `/view` for one file). */
export function FilesTab({ dept, run, live, docs = [] }: { dept: string; run: string | undefined; live: boolean; docs?: readonly DocRow[] }): ReactElement {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  const [open, setOpen] = useState<Open | null>(null)
  const receipts = useReceipts(dept, run)
  // D805: a link may name one file to open (`?file=digest.py`, from a template's "How it's used"): opened once, when the list holds it
  const [params] = useSearchParams()
  const asked = (params.get('file') ?? '').trim().slice(0, 300)
  const followed = useRef('')
  const tests = receipts ? testsOf(receipts) : null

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

  useEffect(() => {
    if (read.status !== 'ready' || !asked || followed.current === asked) return
    followed.current = asked
    const { deliverables, records } = read.files
    const match = (f: RunFile): boolean => f.file === asked || baseName(f.file) === asked
    const made = deliverables.find(match)
    const record = made ? undefined : records.find(match)
    if (made || record) setOpen({ kind: 'file', row: (made ?? record) as RunFile, deliverable: Boolean(made) })
  }, [read, asked])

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
  if (open?.kind === 'tests' && tests) return <TestsView tests={tests} onBack={() => setOpen(null)} />
  if (open?.kind === 'file') {
    const row = open.row
    return (
      <FileView
        dept={dept}
        run={run}
        file={row.file}
        row={row}
        doc={docs.find((d) => d.id === row.type) ?? null}
        deliverable={open.deliverable}
        onBack={() => setOpen(null)}
        receipts={receipts}
        onTests={tests ? () => setOpen({ kind: 'tests' }) : undefined}
      />
    )
  }
  if (!deliverables.length && !records.length) return <p className="team-none">{WORDS.noFiles}</p>
  return (
    <div className="tr-list">
      {deliverables.length > 0 && (
        <section aria-labelledby="tr-made-h">
          <h3 id="tr-made-h" className="team-kicker" data-paged-heading tabIndex={-1}>
            What the team made
          </h3>
          <FileRows rows={deliverables} label="Files" onOpen={(f) => setOpen({ kind: 'file', row: f, deliverable: true })} />
        </section>
      )}
      {tests && (
        <section aria-labelledby="tr-tests-h">
          <h3 id="tr-tests-h" className="team-kicker">
            Tests
          </h3>
          <ul className="tr-files">
            <li>
              <button type="button" className="tr-filerow" onClick={() => setOpen({ kind: 'tests' })}>
                <span className="tr-form" aria-hidden="true">
                  ✓
                </span>
                <span className="tr-filetext">
                  <b className="trunc">Tests</b>
                  <small className="trunc">{`${plural(tests.checks.length, 'test run')}: ${testsLine(tests)}`}</small>
                </span>
              </button>
            </li>
          </ul>
        </section>
      )}
      {records.length > 0 && (
        <Disclosure title="Proof and records" meta={plural(records.length, 'file')}>
          <FileRows rows={records} label="Records" onOpen={(f) => setOpen({ kind: 'file', row: f, deliverable: false })} />
        </Disclosure>
      )}
    </div>
  )
}
