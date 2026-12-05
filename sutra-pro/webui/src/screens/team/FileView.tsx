import { useEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchFileText, fileFrameSrc, fileSrc } from '../../api/teamResult'
import { Markdown } from '../../components/chat/markdown'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { baseName, fileKind, parseTable, WORDS } from './result'
import type { FileKind } from './result'
import '../../styles/team-result.css'

/** CSV / TSV as a table, a page of rows at a time. Every cell is text: no formula is run. */
export function TableBody({ text, sep, complete = true }: { text: string; sep: string; complete?: boolean }): ReactElement {
  // a part that stops mid-row never shows the half row
  const whole = useMemo(() => (complete ? text : text.slice(0, text.lastIndexOf('\n') + 1)), [text, complete])
  const table = useMemo(() => parseTable(whole, sep), [whole, sep])
  const rows = table?.rows ?? []
  const pager = usePagedList({ total: rows.length, defaultSize: 25 })
  if (!table) return <pre className="tr-text">{text}</pre>
  return (
    <div className="tr-table-box">
      <div className="tr-table-wrap">
        <table className="tr-table">
          <thead>
            <tr>
              {table.head.map((c, i) => (
                <th key={i}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageSlice(rows, pager).map((r, i) => (
              <tr key={pager.offset + i}>
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination list={pager} label="Rows" />
    </div>
  )
}

/** A text file's body by its viewer: Markdown through markdown.tsx, a table, JSON pretty-printed (as it is when it is only a part), text or code. */
export function TextBody({ kind, text, file, complete = true }: { kind: FileKind | 'log'; text: string; file: string; complete?: boolean }): ReactElement {
  if (kind === 'markdown') return <Markdown className="md-doc tr-doc" text={text} />
  if (kind === 'table') return <TableBody text={text} sep={/\.tsv$/i.test(file) ? '\t' : ','} complete={complete} />
  let shown = text
  if (kind === 'json' && complete) {
    try {
      shown = JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      shown = text
    }
  }
  return <pre className={`tr-text${kind === 'code' || kind === 'json' ? ' mono' : ''}`}>{shown}</pre>
}

type Read = { status: 'loading' } | { status: 'ready'; text: string } | { status: 'failed' }

/** One file's text from `/api/artifact`, read when `enabled`. */
function useFileText(dept: string, file: string, run: string | undefined, enabled: boolean): Read {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  useEffect(() => {
    if (!enabled) return
    let alive = true
    setRead({ status: 'loading' })
    fetchFileText(dept, file, run).then(
      (text) => alive && setRead({ status: 'ready', text }),
      () => alive && setRead({ status: 'failed' }),
    )
    return () => {
      alive = false
    }
  }, [dept, file, run, enabled])
  return read
}

/** One file of the run, in the viewer for its kind: a page or a picture in a SANDBOXED frame (`sandbox=""`: an opaque origin that runs
 *  nothing and cannot read the app), text, code, a table, JSON and Markdown as text in the app, anything else with a Download link. The file
 *  is named by the run's own list; the server serves nothing else. */
export function FileView({ dept, run, file, onBack }: { dept: string; run: string | undefined; file: string; onBack?: () => void }): ReactElement {
  const kind = fileKind(file)
  const read = useFileText(dept, file, run, kind !== 'frame' && kind !== 'download')
  return (
    <div className="tr-file">
      <div className="tr-file-head">
        {onBack && (
          <button type="button" className="team-link tr-back" onClick={onBack}>
            All files
          </button>
        )}
        <b className="tr-file-path team-mono trunc" title={file}>
          {file}
        </b>
        <a className="btn ghost" href={fileSrc(dept, file, run)} download={baseName(file)}>
          Download
        </a>
      </div>
      {kind === 'frame' ? (
        <iframe className="tr-frame" sandbox="" title={baseName(file)} src={fileFrameSrc(dept, file, run)} />
      ) : kind === 'download' ? (
        <p className="team-none">{WORDS.noPreview}</p>
      ) : read.status === 'loading' ? (
        <p className="team-none" role="status">
          {WORDS.opening}
        </p>
      ) : read.status === 'failed' ? (
        <p className="team-none" role="alert">
          {WORDS.cantShow}
        </p>
      ) : (
        <TextBody kind={kind} text={read.text} file={file} />
      )}
    </div>
  )
}
