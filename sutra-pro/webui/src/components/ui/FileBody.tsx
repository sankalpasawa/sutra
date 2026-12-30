import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { api, refusalText } from '../../api/client'
import { imageTypeOf } from '../../api/catalog'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { baseName, parseTable } from '../../lib/files'
import type { FileKind } from '../../lib/files'
import { Markdown } from '../chat/markdown'
import { Disclosure } from './Disclosure'
import { Pagination } from './Pagination'
import { Waiting } from './States'
import { Seg } from './controls'
import { paint } from './paint'
import '../../styles/file-body.css'

/** Rows of a table shown at a time. */
export const TABLE_PAGE = 50
const NUMBER = /^[-+]?[$€£]?\d[\d,.]*\s?%?$/

/** A CSV or TSV as a table, a page of rows at a time. Every cell is text, no formula is run, and a column of numbers stands at the right. */
export function TableBody({ text, sep, complete = true }: { text: string; sep: string; complete?: boolean }): ReactElement {
  // a part that stops in the middle of a row never shows half of it
  const whole = useMemo(() => (complete ? text : text.slice(0, text.lastIndexOf('\n') + 1)), [text, complete])
  const table = useMemo(() => parseTable(whole, sep), [whole, sep])
  const rows = table?.rows ?? []
  const pager = usePagedList({ total: rows.length, defaultSize: TABLE_PAGE })
  if (!table) return <pre className="k-cb fb-text">{text}</pre>
  const right = table.head.map((_, i) => rows.length > 0 && rows.every((r) => !r[i] || NUMBER.test(r[i]!)) && rows.some((r) => r[i]))
  return (
    <div>
      <div className="fb-wide">
        <table className="fb-table">
          <thead>
            <tr>
              {table.head.map((c, i) => (
                <th key={i} data-right={right[i] || undefined}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageSlice(rows, pager).map((r, i) => (
              <tr key={pager.offset + i}>
                {r.map((c, j) => (
                  <td key={j} data-right={right[j] || undefined}>
                    {c}
                  </td>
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

/** Code with its line numbers. They are a column of their own, so a copy takes the code only, and a line never wraps, so its number stands beside it. */
export function CodeBody({ text, file = '' }: { text: string; file?: string }): ReactElement {
  const count = text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
  const numbers = useMemo(() => Array.from({ length: count }, (_, i) => i + 1).join('\n'), [count])
  const inks = useMemo(() => paint(text, file), [text, file])
  return (
    <div className="k-cb fb-code">
      <pre className="fb-gutter" aria-hidden="true">
        {numbers}
      </pre>
      <pre className="fb-lines" tabIndex={0} aria-label="Code">
        {inks}
      </pre>
    </div>
  )
}

const HEADINGS = 'h1, h2, h3, h4, h5, h6'

/** A written page: read as a page or as its Markdown, with an outline once it has two headings. The outline is taken from the headings that were drawn, so
 *  it cannot name one that is not there; an entry scrolls to its heading and puts the keyboard on it. */
export function MarkdownDoc({ text }: { text: string }): ReactElement {
  const [shown, setShown] = useState<'read' | 'markdown'>('read')
  const page = useRef<HTMLDivElement>(null)
  const [heads, setHeads] = useState<Array<{ level: number; text: string }>>([])
  useEffect(() => {
    const found = page.current ? Array.from(page.current.querySelectorAll(HEADINGS)) : []
    setHeads(found.map((h) => ({ level: Number(h.tagName.slice(1)), text: (h.textContent ?? '').trim() })).filter((h) => h.text))
  }, [text, shown])
  const go = (i: number): void => {
    const el = page.current?.querySelectorAll<HTMLElement>(HEADINGS)[i]
    if (!el) return
    el.tabIndex = -1
    el.scrollIntoView?.({ block: 'start' })
    el.focus({ preventScroll: true })
  }
  const top = Math.min(...heads.map((h) => h.level))
  return (
    <div className="fb-doc">
      <div className="fb-doc-tools">
        {heads.length >= 2 ? (
          <nav aria-label="On this page" className="k-gr">
            <Disclosure title="On this page" meta={heads.length}>
              <ul>
                {heads.map((h, i) => (
                  <li key={i} style={{ paddingLeft: 14 * Math.min(h.level - top, 3) }}>
                    <button type="button" className="k-lk" onClick={() => go(i)}>
                      {h.text}
                    </button>
                  </li>
                ))}
              </ul>
            </Disclosure>
          </nav>
        ) : (
          <span className="k-gr" />
        )}
        <Seg small label="How to show the document" value={shown} onChange={setShown} options={[{ value: 'read', label: 'Read' }, { value: 'markdown', label: 'Markdown' }]} />
      </div>
      {shown === 'markdown' ? (
        <pre className="k-cb fb-text" data-raw="">
          {text}
        </pre>
      ) : (
        <div ref={page}>
          <Markdown className="md-doc" text={text} />
        </div>
      )}
    </div>
  )
}

/** A text file by its kind: a written page, code, a table, JSON put in order (as it is while only a part of it is here), or plain text. The one viewer of the
 *  app, so a file looks the same wherever it is opened. */
export function TextBody({ kind, text, file, complete = true }: { kind: Exclude<FileKind, 'frame' | 'image' | 'download'> | 'log'; text: string; file: string; complete?: boolean }): ReactElement {
  if (kind === 'markdown') return <MarkdownDoc text={text} />
  if (kind === 'code') return <CodeBody text={text} file={file} />
  if (kind === 'table') return <TableBody text={text} sep={/\.tsv$/i.test(file) ? '\t' : ','} complete={complete} />
  let shown = text
  if (kind === 'json' && complete) {
    try {
      shown = JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      shown = text
    }
  }
  return <pre className="k-cb fb-text">{shown}</pre>
}

/** A picture from its own bytes, never in a frame: read with the token and shown from an object URL that is let go of when it closes. The type comes from the
 *  file's name, because the routes answer most pictures as plain text. A drawing (SVG) shown so runs no script. */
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
        if (!res.ok) throw new Error(refusalText(res.status))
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
  if (failed)
    return (
      <p className="k-t14 k-m" role="alert">
        This picture cannot be shown here. It may be over 2 MB.
      </p>
    )
  if (!shown) return <Waiting rows={2} label="Loading the picture" />
  return (
    <div className="fb-picture">
      <img src={shown} alt={alt ?? baseName(file)} />
    </div>
  )
}
