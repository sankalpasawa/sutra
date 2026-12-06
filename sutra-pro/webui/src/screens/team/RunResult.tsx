import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import {
  fetchRunOutput,
  fetchRunOutputResult,
  openRunOutput,
  RESULT_CHUNK,
  resultDownloadHref,
  resultFrameSrc,
  resultPictureSrc,
  showRunOutputFolder,
} from '../../api/teamResult'
import type { FileAction, RealRun, RunRecord } from '../../api/teamResult'
import { Disclosure } from '../../components/ui/Disclosure'
import { PageFrame } from '../../components/ui/PageFrame'
import { teamRoute } from '../../lib/routes'
import { FileImage, TextBody } from '../../components/ui/FileBody'
import { baseName, changeLine, plural, readsInParts, resultKind, when, WORDS } from './result'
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

interface Parts {
  text: string
  /** The byte range shown: `from` .. `to` of `size`. */
  from: number
  to: number
  eof: boolean
  loading: boolean
  failed: boolean
}

const NO_PARTS: Parts = { text: '', from: 0, to: 0, eof: false, loading: true, failed: false }

/** The copied text result, read in parts of `RESULT_CHUNK` bytes, never the whole file at once. A log is read from its end first. */
function useParts(dept: string, id: string, run: string | undefined, size: number, fromEnd: boolean, enabled: boolean) {
  const [parts, setParts] = useState<Parts>(NO_PARTS)
  const live = useRef(parts)
  live.current = parts
  const gen = useRef(0)

  const take = useCallback(
    async (how: 'first' | 'next' | 'before'): Promise<Parts> => {
      const mine = gen.current
      const cur = live.current
      const offset = how === 'before' ? Math.max(0, cur.from - RESULT_CHUNK) : how === 'next' ? cur.to : fromEnd ? Math.max(0, size - RESULT_CHUNK) : 0
      const limit = how === 'before' ? cur.from - offset : RESULT_CHUNK
      setParts((p) => ({ ...p, loading: true, failed: false }))
      try {
        const got = await fetchRunOutputResult(dept, id, offset, limit, run)
        if (mine !== gen.current) return cur
        const next: Parts =
          how === 'before'
            ? { ...cur, text: got.text + cur.text, from: got.offset, loading: false, failed: false }
            : how === 'next'
              ? { ...cur, text: cur.text + got.text, to: got.next, eof: got.eof, loading: false, failed: false }
              : { text: got.text, from: got.offset, to: got.next, eof: got.eof, loading: false, failed: false }
        setParts(next)
        live.current = next
        return next
      } catch {
        if (mine !== gen.current) return cur
        const bad = { ...cur, loading: false, failed: true }
        setParts(bad)
        return bad
      }
    },
    [dept, id, run, size, fromEnd],
  )

  useEffect(() => {
    gen.current += 1
    if (!enabled) return
    setParts(NO_PARTS)
    live.current = NO_PARTS
    void take('first')
    return () => {
      gen.current += 1
    }
  }, [take, enabled])

  const all = useCallback(async () => {
    const mine = gen.current
    let cur = live.current
    while (!cur.eof && !cur.failed && mine === gen.current) cur = await take('next')
  }, [take])

  return { parts, more: () => void take('next'), before: () => void take('before'), all: () => void all() }
}

/** The copied main result in the viewer for its own kind: a built page in a SANDBOXED frame (an opaque origin, no script), a picture or a
 *  drawing as an `<img>` of its bytes (`FileImage`: an SVG shown so runs no script), text read in parts (a document through the Markdown reader, a table, JSON, a log, plain text). */
function MainBody({ dept, run, rec, kind }: { dept: string; run: string | undefined; rec: RunRecord; kind: ResultKind }): ReactElement {
  const main = rec.main
  const reads = readsInParts(kind)
  const tail = kind === 'log'
  const { parts, more, before, all } = useParts(dept, rec.receipt, run, main?.size ?? 0, tail, reads)
  if (!main || kind === 'none') return <p className="team-none">{main && !main.copied ? WORDS.notCopied : WORDS.notText}</p>
  const name = baseName(main.path)
  if (kind === 'page') return <PageFrame title={name} src={resultFrameSrc(dept, rec.receipt, run)} />
  // a drawing is text on the server (read whole, redacted, by the download route); a picture is bytes served inline
  if (kind === 'image') return <FileImage src={resultDownloadHref(dept, rec.receipt, run)} file={main.path} alt={name} />
  if (kind === 'picture') return <FileImage src={resultPictureSrc(dept, rec.receipt, run)} file={main.path} alt={name} />
  if (parts.failed && !parts.text) return <p className="team-none">{WORDS.noRecord}</p>
  if (parts.loading && !parts.text) {
    return (
      <p className="team-none" role="status">
        {WORDS.opening}
      </p>
    )
  }
  const shown = parts.to - parts.from
  const whole = parts.from === 0 && parts.eof
  return (
    <div className="tr-body">
      {tail && parts.from > 0 && (
        <div className="tr-acts">
          <button type="button" className="btn ghost" disabled={parts.loading} onClick={before}>
            Show the part before this
          </button>
        </div>
      )}
      <TextBody kind={kind === 'doc' ? 'markdown' : kind === 'table' ? 'table' : kind === 'json' ? 'json' : 'text'} text={parts.text} file={main.path} complete={whole} />
      {!(parts.eof && !(tail && parts.from > 0)) && (
        <div className="tr-acts">
          {!tail && (
            <>
              <button type="button" className="btn ghost" disabled={parts.loading} onClick={more}>
                Show more
              </button>
              <button type="button" className="btn ghost" disabled={parts.loading} onClick={all}>
                Show all
              </button>
            </>
          )}
          <span className="tr-note">
            {tail ? 'The end of the file' : 'The first part'}: {plural(shown, 'byte')} of {plural(main.size, 'byte')}
            {parts.loading ? ', loading…' : ''}
          </span>
        </div>
      )}
      {parts.failed && <p className="team-none">{WORDS.noRecord}</p>}
    </div>
  )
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
