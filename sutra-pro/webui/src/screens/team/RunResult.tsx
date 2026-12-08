import { useCallback, useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import {
  fetchRunOutput,
  fetchRunOutputResult,
  openRunOutput,
  PAGE_SLACK,
  RESULT_CHUNK,
  RESULT_PAGE,
  resultDownloadHref,
  resultFrameSrc,
  resultPictureSrc,
  showRunOutputFolder,
} from '../../api/teamResult'
import type { FileAction, MainResult, RealRun, RunRecord } from '../../api/teamResult'
import { Disclosure } from '../../components/ui/Disclosure'
import { PageFrame } from '../../components/ui/PageFrame'
import { Pagination } from '../../components/ui/Pagination'
import { usePagedList, useRequestSequence } from '../../hooks/usePagedList'
import { teamRoute } from '../../lib/routes'
import { FileImage, TextBody } from '../../components/ui/FileBody'
import { baseName, changeLine, cutAt, pageSpan, plural, resultKind, when, WORDS } from './result'
import type { ResultKind } from './result'
import '../../styles/team-result.css'

const STATUS_LINE: Record<string, string> = {
  passed: 'Status: passed',
  partial: 'Status: partial',
  failed: 'Status: failed',
  not_judged: 'Status: not judged',
}

type RecordRead = { status: 'loading' } | { status: 'ready'; rec: RunRecord } | { status: 'missing' } | { status: 'failed' }

/** The record of one real run (`GET /api/run-output?dept=&id=`). A 404 is `missing`: the run left no record the app can read. */
function useRecord(dept: string, id: string, run: string | undefined): RecordRead {
  const [read, setRead] = useState<RecordRead>({ status: 'loading' })
  useEffect(() => {
    let alive = true
    setRead({ status: 'loading' })
    fetchRunOutput(dept, id, run).then(
      (rec) => alive && setRead(rec ? { status: 'ready', rec } : { status: 'missing' }),
      (e: unknown) => alive && setRead(e instanceof ApiError && e.status === 404 ? { status: 'missing' } : { status: 'failed' }),
    )
    return () => {
      alive = false
    }
  }, [dept, id, run])
  return read
}

interface PartRead {
  /** The text of the page last read ('' until the first answer). */
  text: string
  loading: boolean
  failed: boolean
}

const NO_PART: PartRead = { text: '', loading: true, failed: false }

/** One page of the copied text result (`GET /api/run-output/result`): bytes `[from, to)` and the slack the engine needs to hand over a character that straddles the end,
 *  cut to the page by `cutAt`. The page already on screen stays while the next is read. `size` is what the copy says it is (redaction can make it differ from the record's):
 *  `onSize` is told when it differs, so the pages are laid out again on the truth. `again` re-reads the same page. */
function usePart(dept: string, id: string, run: string | undefined, span: { from: number; to: number }, onSize: (n: number) => void, again: number): PartRead {
  const [read, setRead] = useState<PartRead>(NO_PART)
  const { begin } = useRequestSequence()
  const { from, to } = span
  useEffect(() => {
    const current = begin()
    setRead((r) => ({ ...r, loading: true, failed: false }))
    fetchRunOutputResult(dept, id, from, to - from + PAGE_SLACK, run).then(
      (got) => {
        if (!current()) return
        setRead({ text: cutAt(got.text, got.next, to), loading: false, failed: false })
        if (got.size > 0) onSize(got.size)
      },
      () => {
        if (current()) setRead((r) => ({ ...r, loading: false, failed: true }))
      },
    )
  }, [dept, id, run, from, to, begin, onSize, again])
  return read
}

/** A text result (a document, JSON, a log, plain text) one numbered page of bytes at a time, with the shared pager: the page is replaced, never grown. A log opens on its
 *  last page, which is a whole page long, so its end is what is read first. The pager sits ABOVE the text and moves neither focus nor scroll on a turn (it has no heading to
 *  send them to): it stays under the reader's pointer while the page below it changes, which on a narrow screen, where this tab is far down the page, is the only way to
 *  turn page after page without scrolling back to the pager each time. */
function TextPages({ dept, run, rec, kind }: { dept: string; run: string | undefined; rec: RunRecord; kind: ResultKind }): ReactElement {
  const main = rec.main as MainResult
  const tail = kind === 'log'
  const [size, setSize] = useState(main.size)
  const list = usePagedList({ total: size, defaultSize: RESULT_PAGE, mode: 'state', startAt: tail ? 'last' : undefined })
  const span = pageSpan(size, list.page, RESULT_PAGE, tail)
  const [again, setAgain] = useState(0)
  const onSize = useCallback((n: number) => setSize((was) => (was === n ? was : n)), [])
  const read = usePart(dept, rec.receipt, run, span, onSize, again)
  if (read.failed && !read.text) return <p className="team-none">{WORDS.noRecord}</p>
  if (read.loading && !read.text) {
    return (
      <p className="team-none" role="status">
        {WORDS.opening}
      </p>
    )
  }
  // the count is of THIS page's bytes (a log's pages are laid out from its end, so they are not `(page - 1) * size`)
  const shown = { ...list, first: span.from + 1, last: span.to }
  const many = span.pages > 1
  return (
    <div className="tr-body">
      <Pagination list={shown} label="Result" unit="bytes" busy={read.loading} />
      {many && <p className="tr-note">{WORDS.cutBySize}</p>}
      <TextBody key={kind === 'doc' ? 'doc' : list.page} kind={kind === 'doc' ? 'markdown' : kind === 'json' ? 'json' : 'text'} text={read.text} file={main.path} complete={!many} />
      {read.failed && (
        <div className="tr-acts">
          <p className="team-none" role="alert">
            {WORDS.partFailed}
          </p>
          <button type="button" className="btn ghost" onClick={() => setAgain((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
    </div>
  )
}

/** The most parts one table is read in: the engine copies at most 5 MB and answers 256 KB a part, so 20; a runaway answer stops here. */
const TABLE_PARTS = 24

interface TableRead {
  text: string
  /** The whole file has been read. */
  done: boolean
  failed: boolean
}

/** A CSV / TSV is read part after part, from where each ended (`next`), into one text, so its header and every row are whole; the rows are then paged by the table's
 *  own pager (`TableBody`: 50 a page). The first rows show as soon as the first part is here. */
function useTable(dept: string, id: string, run: string | undefined): TableRead {
  const [read, setRead] = useState<TableRead>({ text: '', done: false, failed: false })
  useEffect(() => {
    let alive = true
    setRead({ text: '', done: false, failed: false })
    void (async () => {
      let offset = 0
      let text = ''
      for (let part = 0; part < TABLE_PARTS; part += 1) {
        let got
        try {
          got = await fetchRunOutputResult(dept, id, offset, RESULT_CHUNK, run)
        } catch {
          if (alive) setRead({ text, done: false, failed: true })
          return
        }
        if (!alive) return
        text += got.text
        if (got.eof) {
          setRead({ text, done: true, failed: false })
          return
        }
        if (got.next <= offset) break // a part that does not move on: what is read is all there will be, and it is not the whole file
        setRead({ text, done: false, failed: false })
        offset = got.next
      }
      if (alive) setRead({ text, done: false, failed: true })
    })()
    return () => {
      alive = false
    }
  }, [dept, id, run])
  return read
}

function TableResult({ dept, run, rec }: { dept: string; run: string | undefined; rec: RunRecord }): ReactElement {
  const main = rec.main as MainResult
  const read = useTable(dept, rec.receipt, run)
  if (read.failed && !read.text) return <p className="team-none">{WORDS.noRecord}</p>
  if (!read.done && !read.failed && !read.text) {
    return (
      <p className="team-none" role="status">
        {WORDS.opening}
      </p>
    )
  }
  return (
    <div className="tr-body">
      <TextBody kind="table" text={read.text} file={main.path} complete={read.done} />
      {!read.done && !read.failed && (
        <p className="tr-note" role="status">
          {WORDS.readingTable}
        </p>
      )}
      {read.failed && <p className="team-none">{WORDS.noRecord}</p>}
    </div>
  )
}

/** The copied main result in the viewer for its own kind: a built page in a SANDBOXED frame (an opaque origin, no script), a picture or a drawing as an `<img>` of its bytes
 *  (`FileImage`: an SVG shown so runs no script), a table read whole in parts and paged by rows, any other text one numbered page of bytes at a time. */
function MainBody({ dept, run, rec, kind }: { dept: string; run: string | undefined; rec: RunRecord; kind: ResultKind }): ReactElement {
  const main = rec.main
  if (!main || kind === 'none') return <p className="team-none">{main && !main.copied ? WORDS.notCopied : WORDS.notText}</p>
  const name = baseName(main.path)
  if (kind === 'page') return <PageFrame title={name} src={resultFrameSrc(dept, rec.receipt, run)} />
  // a drawing is text on the server (read whole, redacted, by the download route); a picture is bytes served inline
  if (kind === 'image') return <FileImage src={resultDownloadHref(dept, rec.receipt, run)} file={main.path} alt={name} />
  if (kind === 'picture') return <FileImage src={resultPictureSrc(dept, rec.receipt, run)} file={main.path} alt={name} />
  if (kind === 'table') return <TableResult dept={dept} run={run} rec={rec} />
  return <TextPages dept={dept} run={run} rec={rec} kind={kind} />
}

/** The words of a run that ran a program for real, from its own record: the kicker, the title and the status are code's facts. */
function kickerOf(rec: RunRecord): string {
  if (rec.status === 'failed') return 'Ran, but it failed'
  if (rec.main) return rec.status === 'partial' ? 'Your result, but it is partial' : rec.status === 'not_judged' ? 'Your result, not judged' : 'Your result'
  return rec.results.length > 1 ? 'The run wrote these files' : 'The run finished and left no result file'
}

function titleOf(rec: RunRecord): string {
  if (rec.status === 'failed') return rec.timedOut ? 'It was stopped at the time limit.' : `It ended with exit code ${rec.exit ?? 'unknown'}.`
  if (rec.main) return baseName(rec.main.path)
  return rec.results.length > 1 ? plural(rec.results.length, 'file') : ''
}

function seconds(rec: RunRecord): number | null {
  const s = (Date.parse(rec.endedAt) - Date.parse(rec.startedAt)) / 1000
  return Number.isFinite(s) && s >= 0 ? Math.round(s) : null
}

/** Open file / Show in folder. Both are POSTs with the token; the engine decides what may be opened and says why in plain words. */
function Actions({ dept, run, rec }: { dept: string; run: string | undefined; rec: RunRecord }): ReactElement {
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async (act: (d: string, i: string, r?: string) => Promise<FileAction>, done: string): Promise<void> => {
    setBusy(true)
    setMsg('')
    const res = await act(dept, rec.receipt, run)
    setBusy(false)
    setMsg(res.ok ? done : res.error)
  }
  return (
    <>
      <div className="tr-acts">
        {rec.main && (
          <button type="button" className="btn ghost" disabled={busy} onClick={() => void go(openRunOutput, 'Opened on your computer.')}>
            Open file
          </button>
        )}
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void go(showRunOutputFolder, 'Shown in its folder.')}>
          Show in folder
        </button>
        {rec.main?.copied && (
          <a className="btn ghost" href={resultDownloadHref(dept, rec.receipt, run)} download={baseName(rec.main.path)}>
            Download
          </a>
        )}
      </div>
      {msg && (
        <p className="tr-note" role="status">
          {msg}
        </p>
      )}
    </>
  )
}

function Record({ dept, run, rec, latest }: { dept: string; run: string | undefined; rec: RunRecord; latest: boolean }): ReactElement {
  const failed = rec.status === 'failed'
  const kind = resultKind(rec.main)
  const title = titleOf(rec)
  const secs = seconds(rec)
  const made = [...rec.created, ...rec.changed]
  const said = rec.summary
  const ran = [plural(made.length, 'file') + ' built', `checked by ${said?.by === 'audit' ? 'Audit' : 'code'}`, secs === null ? '' : `ran for ${plural(secs, 'second')}`].filter(Boolean)
  return (
    <div className="tr-run">
      <section className={`tr-card${failed ? ' tr-fail' : ''}`}>
        <p className="tr-kick">
          {rec.dryRun ? 'Dry run, nothing sent: ' : ''}
          {kickerOf(rec)}
          {latest ? '' : ' (an earlier run)'}
        </p>
        {title && <h2 className="tr-title">{title}</h2>}
        <p className="tr-note">{[`In ${rec.folderShown}`, changeLine(rec), when(rec.endedAt)].filter(Boolean).join(' · ')}</p>
        <Actions dept={dept} run={run} rec={rec} />
      </section>
      <section className="tr-sum">
        {STATUS_LINE[rec.status] && <p className="tr-status">{STATUS_LINE[rec.status]}</p>}
        {said &&
          said.text
            .split(/\r?\n/)
            .filter((l) => l.trim())
            .map((l, i) => <p key={i}>{l}</p>)}
        {said && <small className="tr-note">{said.by === 'audit' ? 'Summary written by Audit, who read the result.' : "Summary written by code, from the run's record."}</small>}
      </section>
      {failed ? (
        <>
          {rec.stderr.tail && <pre className="tr-text tr-err">{rec.stderr.tail}</pre>}
          {made.length > 0 && (
            <div>
              <h3 className="team-kicker">What it created before it failed</h3>
              <ul className="tr-paths">
                {made.map((f) => (
                  <li key={f} className="team-mono trunc" title={f}>
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : rec.main ? (
        <MainBody dept={dept} run={run} rec={rec} kind={kind} />
      ) : rec.results.length > 1 ? (
        <ul className="tr-paths">
          {rec.results.map((f) => (
            <li key={f} className="team-mono trunc" title={f}>
              {f}
            </li>
          ))}
        </ul>
      ) : null}
      <Disclosure
        title="What the script printed"
        meta={`${plural(rec.stdout.linesTotal, 'line')}${rec.stderr.linesTotal ? `, ${plural(rec.stderr.linesTotal, 'line')} of errors or warnings` : ', no errors'}`}
        reveal={!failed && !rec.main}
      >
        {rec.stdout.tail ? <pre className="tr-text">{rec.stdout.tail}</pre> : <p className="team-none">It printed nothing.</p>}
        {rec.stdout.truncated && <p className="tr-note">{`The last lines of ${plural(rec.stdout.linesTotal, 'line')}.`}</p>}
        {rec.stderr.tail && !failed && (
          <>
            <p className="tr-note">Errors and warnings it printed</p>
            <pre className="tr-text">{rec.stderr.tail}</pre>
          </>
        )}
      </Disclosure>
      <Disclosure title="How it was made" meta={ran.join(', ')}>
        <p className="tr-note team-mono">{`Command: ${rec.command.join(' ')}`}</p>
        {made.length > 0 && (
          <ul className="tr-paths">
            {made.map((f) => (
              <li key={f} className="team-mono trunc" title={f}>
                {f}
              </li>
            ))}
          </ul>
        )}
        <Link className="team-link" to={teamRoute(dept, { tab: 'how', run })}>
          Open How it was made
        </Link>
      </Disclosure>
    </div>
  )
}

/** The Result of a run that ran a program for real: its own record first (`/api/run-output`), then the copied main result in the viewer for
 *  its kind. The latest run is shown; the earlier ones are one click away. Nothing here reads the run's printed `output`. */
export function RunResult({ dept, run, runs }: { dept: string; run: string | undefined; runs: RealRun[] }): ReactElement {
  const [pick, setPick] = useState('')
  const row = runs.find((r) => r.id === pick) ?? runs[runs.length - 1]
  const read = useRecord(dept, row.id, run)
  const latest = row === runs[runs.length - 1]
  return (
    <div className="tr-wrap">
      {read.status === 'loading' ? (
        <p className="team-none" role="status">
          {WORDS.opening}
        </p>
      ) : read.status === 'ready' ? (
        <Record key={`${row.id}|${run ?? ''}`} dept={dept} run={run} rec={read.rec} latest={latest} />
      ) : read.status === 'missing' ? (
        <p className="team-none">{WORDS.noRecord}</p>
      ) : (
        <p className="team-none" role="alert">
          The result could not be read. Try again in a moment.
        </p>
      )}
      {runs.length > 1 && (
        <Disclosure title="Earlier runs" meta={plural(runs.length - 1, 'earlier run')}>
          <ul className="tr-runs">
            {runs
              .slice()
              .reverse()
              .map((r) => (
                <li key={r.id}>
                  <button type="button" className="team-link" aria-current={r === row ? 'true' : undefined} onClick={() => setPick(r.id)}>
                    {when(r.t) || r.id}
                  </button>
                  <span className="tr-note">
                    {r === runs[runs.length - 1] ? 'Latest run' : ''}
                    {r.exit === 0 ? '' : ' failed'}
                    {r.result ? ` · ${baseName(r.result)}` : ''}
                  </span>
                </li>
              ))}
          </ul>
        </Disclosure>
      )}
    </div>
  )
}
