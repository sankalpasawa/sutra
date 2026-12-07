import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { api } from '../../api/client'
import { imageTypeOf } from '../../api/catalog'
import { Markdown } from '../chat/markdown'
import { Disclosure } from './Disclosure'
import { Pagination } from './Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { parseTable, WORDS } from '../../screens/team/result'
import type { FileKind } from '../../screens/team/result'
import '../../styles/team-result.css'
import '../../styles/doc-bar.css'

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

/** Code with its line numbers: the numbers are their own column (never part of the text, so a copy takes the code only), and a line never
 *  wraps, so a number always sits beside its own line. */
export function CodeBody({ text }: { text: string }): ReactElement {
  const count = useMemo(() => {
    const n = text.split('\n').length
    return text.endsWith('\n') ? n - 1 : n
  }, [text])
  const numbers = useMemo(() => Array.from({ length: count }, (_, i) => i + 1).join('\n'), [count])
  return (
    <div className="tr-code">
      <pre className="tr-gutter mono" aria-hidden="true" data-lines={count}>
        {numbers}
      </pre>
      <pre className="tr-codetext mono" tabIndex={0} aria-label="Code">
        {text}
      </pre>
    </div>
  )
}

interface Heading {
  level: number
  text: string
}

const HEADINGS = 'h1, h2, h3, h4, h5, h6'

/** A Markdown document with the two things a reader of one wants: a switch between the rendered page and the source text (`Read` /
 *  `Markdown`, the source in a `pre` with `data-raw`), and, once the page has two headings or more, an outline ("On this page") whose
 *  entries are buttons that scroll to their heading and put the keyboard there. The outline is read from the headings the page drew, so
 *  it can never name one that is not there. */
export function MarkdownDoc({ text }: { text: string }): ReactElement {
  const [raw, setRaw] = useState(false)
  const page = useRef<HTMLDivElement>(null)
  const [heads, setHeads] = useState<Heading[]>([])
  useEffect(() => {
    const found = raw || !page.current ? [] : Array.from(page.current.querySelectorAll(HEADINGS))
    setHeads(found.map((h) => ({ level: Number(h.tagName.slice(1)), text: (h.textContent ?? '').trim() })).filter((h) => h.text))
  }, [text, raw])
  const go = (i: number): void => {
    const el = page.current?.querySelectorAll<HTMLElement>(HEADINGS)[i]
    if (!el) return
    el.tabIndex = -1
    el.scrollIntoView?.({ block: 'start' })
    el.focus({ preventScroll: true })
  }
  const top = heads.length ? Math.min(...heads.map((h) => h.level)) : 1
  return (
    <div className="tr-mdoc">
      <div className="tr-mdtools">
        <div className="seg" role="group" aria-label="How to show the document">
          <button type="button" aria-pressed={!raw} className={raw ? '' : 'on'} onClick={() => setRaw(false)}>
            Read
          </button>
          <button type="button" aria-pressed={raw} className={raw ? 'on' : ''} onClick={() => setRaw(true)}>
            Markdown
          </button>
        </div>
      </div>
      {!raw && heads.length >= 2 && (
        <nav aria-label="On this page">
          <Disclosure title="On this page" meta={heads.length}>
            <ul className="tr-outline">
              {heads.map((h, i) => (
                <li key={i} style={{ paddingLeft: `calc(var(--space-3) * ${Math.min(h.level - top, 3)})` }}>
                  <button type="button" className="team-link" onClick={() => go(i)}>
                    {h.text}
                  </button>
                </li>
              ))}
            </ul>
          </Disclosure>
        </nav>
      )}
      {raw ? (
        <pre className="tr-text mono" data-raw="">
          {text}
        </pre>
      ) : (
        <div ref={page}>
          <Markdown className="md-doc tr-doc" text={text} />
        </div>
      )}
    </div>
  )
}

/** The one document viewer of the app: a text file's body by its kind. Markdown goes through markdown.tsx (tables, lists, quotes,
 *  links), a CSV / TSV is a paged table, JSON is pretty-printed (as it is when it is only a part), anything else is text or code. The
 *  team page's Result and Files tabs, the project page's brief and Files tab and the Library catalog all use it, so one file
 *  looks the same wherever it is opened. Never a frame and never HTML built by hand. */
export function TextBody({ kind, text, file, complete = true }: { kind: Exclude<FileKind, 'frame' | 'image' | 'download'> | 'log'; text: string; file: string; complete?: boolean }): ReactElement {
  if (kind === 'markdown') return <MarkdownDoc text={text} />
  if (kind === 'code') return <CodeBody text={text} />
  if (kind === 'table') return <TableBody text={text} sep={/\.tsv$/i.test(file) ? '\t' : ','} complete={complete} />
  let shown = text
  if (kind === 'json' && complete) {
    try {
      shown = JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      shown = text
    }
  }
  return <pre className={`tr-text${kind === 'json' ? ' mono' : ''}`}>{shown}</pre>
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
