import { useEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { api } from '../../api/client'
import { imageTypeOf } from '../../api/catalog'
import { Markdown } from '../chat/markdown'
import { Pagination } from './Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { parseTable, WORDS } from '../../screens/team/result'
import type { FileKind } from '../../screens/team/result'
import '../../styles/team-result.css'

/** Rows of a CSV / TSV shown to a page. */
export const TABLE_PAGE = 50

/** CSV / TSV as a table, a page of rows at a time ("1–50 of 5,000"). Every cell is text: no formula is run. */
export function TableBody({ text, sep, complete = true }: { text: string; sep: string; complete?: boolean }): ReactElement {
  // a part that stops mid-row never shows the half row
  const whole = useMemo(() => (complete ? text : text.slice(0, text.lastIndexOf('\n') + 1)), [text, complete])
  const table = useMemo(() => parseTable(whole, sep), [whole, sep])
  const rows = table?.rows ?? []
  const pager = usePagedList({ total: rows.length, defaultSize: TABLE_PAGE })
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

/** The one document viewer of the app: a text file's body by its kind. Markdown goes through markdown.tsx (tables, lists, quotes,
 *  links), a CSV / TSV is a paged table, JSON is pretty-printed (as it is when it is only a part), anything else is text or code. The
 *  team page's Result and Files tabs, the project page's brief and Files tab and the Library catalog all use it, so one file
 *  looks the same wherever it is opened. Never a frame and never HTML built by hand. */
export function TextBody({ kind, text, file, complete = true }: { kind: Exclude<FileKind, 'frame' | 'image' | 'download'> | 'log'; text: string; file: string; complete?: boolean }): ReactElement {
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

/** A picture (png, jpg, gif, webp, svg) as an `<img>` of its own bytes, never a frame: the bytes are read once from `src` (with the token),
 *  typed by the file's extension (the file routes answer most pictures as text/plain, which an `<img>` will not take for an SVG), and shown
 *  from an object URL that is let go of when the picture closes or changes. An SVG shown this way runs no script and reads nothing of the
 *  app. The alt text is `alt`, by default the file's own name. */
export function FileImage({ src, file, alt }: { src: string; file: string; alt?: string }): ReactElement {
  const [shown, setShown] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    let made = ''
    setShown(null)
    setFailed(false)
    fetch(src, { headers: { 'X-Sutra-Token': api.token }, cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`GET ${src} -> ${res.status}`)
        return new Blob([await res.arrayBuffer()], { type: imageTypeOf(file) })
      })
      .then((b) => {
        if (!alive) return
        made = URL.createObjectURL(b)
        setShown(made)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [src, file])
  if (failed) {
    return (
      <p className="team-none" role="alert">
        {WORDS.cantShow}
      </p>
    )
  }
  if (!shown) {
    return (
      <p className="team-none" role="status">
        {WORDS.opening}
      </p>
    )
  }
  return (
    <div className="tr-pic">
      <img src={shown} alt={alt ?? file.split('/').pop() ?? file} />
    </div>
  )
}
