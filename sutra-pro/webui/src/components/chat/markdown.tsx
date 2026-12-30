/** markdown.tsx — a model's reply drawn as formatted text, as React nodes (never HTML). Migration of
 *  sutra_app/ui/static/js/chat_markdown.js. The text is UNTRUSTED (whatever a model wrote); because the
 *  output is React elements with text as children, React escapes it, so no "<" of the text can become an
 *  element and the "no HTML" rule holds (a `[label](url)` and a bare address stay plain text, so the page makes
 *  no external URL from a reply). The ONE link is in-app: the exact word `/p/prj_<12 hex>` an org-chat note ends
 *  with (sutra_app/agent/runner.py:65) becomes a router Link "Open the project" to projectRoute(id).
 *  `renderText` lets a caller decorate PLAIN-TEXT runs only (a wikilink, a tag), never code spans or blocks.
 *
 *  Blocks: paragraphs (a single newline is a <br/>), fenced code (``` / ~~~, an unclosed fence runs to the
 *  end), headings (# to ######, drawn h3-h6), lists (- * + and 1. / 1), nested by indent, tables (a header
 *  row then a |---| separator; : aligns a column), quotes (>), rules (--- *** ___). Inline: code,
 *  bold, italic, strikethrough, and a backslash before a mark keeps the mark. `streaming` holds the
 *  last line that would re-shape (an unfinished table row, a header whose separator has not arrived).
 */
import type { ReactElement, ReactNode } from 'react'
import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { projectRoute } from '../../lib/routes'
import '../../styles/markdown.css'

const MAX_LIST_DEPTH = 6
const MAX_QUOTE_DEPTH = 4
const MAX_COLUMNS = 50
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
const normal = (v: string): string => (typeof v === 'string' ? v : '').replace(/\r\n?/g, '\n').replace(CONTROL, '')

type Align = '' | 'c' | 'r'
export type MdBlock =
  | { t: 'p'; lines: string[] }
  | { t: 'code'; text: string }
  | { t: 'h'; level: number; text: string }
  | { t: 'hr' }
  | { t: 'quote'; blocks: MdBlock[] }
  | { t: 'list'; items: MdListItem[] }
  | { t: 'table'; head: string[]; aligns: Align[]; rows: string[][] }
export interface MdListItem {
  ordered: boolean
  start: number
  lines: string[]
  children: MdListItem[]
}

const blank = (line: string): boolean => line.trim() === ''
function indentOf(line: string): number {
  let n = 0
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === ' ') n += 1
    else if (line[i] === '\t') n += 4 - (n % 4)
    else break
  }
  return n
}
const FENCE_OPEN = /^([ \t]*)(`{3,}|~{3,})(.*)$/
const FENCE_CLOSE = /^[ \t]*(`{3,}|~{3,})[ \t]*$/
function fenceOpen(line: string): { indent: number; marker: string } | null {
  const m = FENCE_OPEN.exec(line)
  if (!m || (m[2][0] === '`' && m[3].indexOf('`') >= 0)) return null
  return { indent: indentOf(m[1]), marker: m[2] }
}
function closes(line: string, marker: string): boolean {
  const m = FENCE_CLOSE.exec(line)
  return m !== null && m[1][0] === marker[0] && m[1].length >= marker.length
}
function fenceAt(value: string): string {
  let open = ''
  for (const line of normal(value).split('\n')) {
    if (open !== '') {
      if (closes(line, open)) open = ''
    } else {
      const f = fenceOpen(line)
      if (f) open = f.marker
    }
  }
  return open
}
function isRule(line: string): boolean {
  if (indentOf(line) > 3) return false
  const s = line.replace(/[ \t]/g, '')
  return s.length >= 3 && /^(?:-+|\*+|_+)$/.test(s)
}
function heading(line: string): { level: number; words: string } | null {
  const m = /^ {0,3}(#{1,6})(?=[ \t]|$)/.exec(line)
  if (!m) return null
  let words = line.slice(m[0].length).trim()
  let end = words.length
  while (end > 0 && words[end - 1] === '#') end -= 1
  if (end < words.length && (end === 0 || words[end - 1] === ' ' || words[end - 1] === '\t')) words = words.slice(0, end).trim()
  return words === '' ? null : { level: m[1].length, words }
}
const QUOTE = /^ {0,3}> ?/
const isQuote = (line: string): boolean => QUOTE.test(line)
const BULLET = /^([ \t]*)([-*+])[ \t]+(.*)$/
const NUMBER = /^([ \t]*)(\d{1,9})[.)][ \t]+(.*)$/
function listItem(line: string): { indent: number; ordered: boolean; start: number; words: string } | null {
  if (isRule(line)) return null
  let m = BULLET.exec(line)
  if (m) return { indent: indentOf(m[1]), ordered: false, start: 1, words: m[3] }
  m = NUMBER.exec(line)
  if (m) return { indent: indentOf(m[1]), ordered: true, start: Number(m[2]), words: m[3] }
  return null
}
function cells(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const out: string[] = []
  let cell = ''
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      cell += '|'
      i += 1
    } else if (s[i] === '|') {
      out.push(cell.trim())
      cell = ''
    } else cell += s[i]
  }
  out.push(cell.trim())
  return out
}
function separator(line: string): Align[] | null {
  if (line.indexOf('|') < 0 || line.indexOf('-') < 0) return null
  for (let i = 0; i < line.length; i += 1) if ('|-: \t'.indexOf(line[i]) < 0) return null
  const out: Align[] = []
  for (const c of cells(line)) {
    if (!/^:?-+:?$/.test(c)) return null
    out.push(c.endsWith(':') ? (c.startsWith(':') ? 'c' : 'r') : '')
  }
  return out
}
function tableAt(lines: string[], i: number): { head: string[]; aligns: Align[] } | null {
  if (lines[i].indexOf('|') < 0 || i + 1 >= lines.length) return null
  const aligns = separator(lines[i + 1])
  if (!aligns || aligns.length > MAX_COLUMNS) return null
  const head = cells(lines[i])
  return head.length === aligns.length ? { head, aligns } : null
}
function tableShaped(line: string): boolean {
  if (line.trim().startsWith('|')) return true
  const first = line.indexOf('|')
  return first >= 0 && line.indexOf('|', first + 1) >= 0
}

const startsBlock = (lines: string[], i: number): boolean =>
  fenceOpen(lines[i]) !== null || isRule(lines[i]) || heading(lines[i]) !== null || isQuote(lines[i]) || listItem(lines[i]) !== null || tableAt(lines, i) !== null

/* ---------------- block parse ---------------- */
function listBlock(lines: string[], i: number): { item: MdListItem[]; next: number } {
  // Parse one list run into a flat-by-indent tree. Kept simple: items nest when the indent grows.
  const items: MdListItem[] = []
  const stack: Array<{ indent: number; item: MdListItem }> = []
  let j = i
  const goesOn = (line: string): boolean => !blank(line) && indentOf(line) > 0 && !fenceOpen(line)
  while (j < lines.length) {
    const it = listItem(lines[j])
    if (it) {
      const node: MdListItem = { ordered: it.ordered, start: it.start, lines: [it.words.trim()], children: [] }
      while (stack.length > 0 && it.indent < stack[stack.length - 1].indent) stack.pop()
      if (stack.length === 0 || it.indent <= stack[0].indent) {
        if (stack.length === 0) {
          items.push(node)
          stack.length = 0
          stack.push({ indent: it.indent, item: node })
        } else {
          items.push(node)
          stack.length = 0
          stack.push({ indent: it.indent, item: node })
        }
      } else if (stack.length < MAX_LIST_DEPTH) {
        stack[stack.length - 1].item.children.push(node)
        stack.push({ indent: it.indent, item: node })
      } else {
        stack[stack.length - 1].item.children.push(node)
      }
      j += 1
      continue
    }
    if (goesOn(lines[j])) {
      const top = stack[stack.length - 1]
      if (top) top.item.lines.push(lines[j].trim())
      j += 1
      continue
    }
    if (!blank(lines[j])) break
    let k = j
    while (k < lines.length && blank(lines[k])) k += 1
    if (k < lines.length && (listItem(lines[k]) || goesOn(lines[k]))) {
      j = k
      continue
    }
    break
  }
  return { item: items, next: j }
}

export function parseBlocks(src: string, depth = 0): MdBlock[] {
  const lines = src.split('\n')
  const out: MdBlock[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (blank(line)) {
      i += 1
      continue
    }
    const fence = fenceOpen(line)
    if (fence) {
      const body: string[] = []
      let j = i + 1
      while (j < lines.length && !closes(lines[j], fence.marker)) {
        body.push(lines[j].slice(Math.min(fence.indent, indentOf(lines[j]))))
        j += 1
      }
      while (body.length > 0 && blank(body[body.length - 1])) body.pop()
      out.push({ t: 'code', text: body.join('\n') })
      i = j < lines.length ? j + 1 : j
      continue
    }
    if (isRule(line)) {
      out.push({ t: 'hr' })
      i += 1
      continue
    }
    const h = heading(line)
    if (h) {
      out.push({ t: 'h', level: h.level, text: h.words })
      i += 1
      continue
    }
    if (isQuote(line)) {
      const inner: string[] = []
      while (i < lines.length && isQuote(lines[i])) {
        inner.push(lines[i].replace(QUOTE, ''))
        i += 1
      }
      out.push({ t: 'quote', blocks: depth + 1 < MAX_QUOTE_DEPTH ? parseBlocks(inner.join('\n'), depth + 1) : [{ t: 'p', lines: inner }] })
      continue
    }
    const table = tableAt(lines, i)
    if (table) {
      let j = i + 2
      const rows: string[][] = []
      while (j < lines.length && !blank(lines[j]) && lines[j].indexOf('|') >= 0) {
        rows.push(cells(lines[j]).slice(0, table.head.length))
        j += 1
      }
      out.push({ t: 'table', head: table.head, aligns: table.aligns, rows })
      i = j
      continue
    }
    if (listItem(line)) {
      const r = listBlock(lines, i)
      out.push({ t: 'list', items: r.item })
      i = r.next
      continue
    }
    const para = [line.trim()]
    i += 1
    while (i < lines.length && !blank(lines[i]) && !startsBlock(lines, i)) {
      para.push(lines[i].trim())
      i += 1
    }
    out.push({ t: 'p', lines: para })
  }
  return out
}

/* ---------------- inline parse → React ---------------- */
type Inline = { k: 'text'; v: string } | { k: 'code'; v: string } | { k: 'strong'; v: Inline[] } | { k: 'em'; v: Inline[] } | { k: 'del'; v: Inline[] }

/** Parse one line's inline marks. Code spans split off first (highest precedence); a backslash before
 *  a mark keeps that character literal (it never opens or closes emphasis). Adjacent plain text is
 *  merged so an escaped run comes back as one text node. */
export function parseInline(src: string): Inline[] {
  type Seg = { kind: 'code' | 'raw' | 'lit'; v: string }
  const segments: Seg[] = []
  let i = 0
  let buf = ''
  const flushRaw = (): void => {
    if (buf) {
      segments.push({ kind: 'raw', v: buf })
      buf = ''
    }
  }
  while (i < src.length) {
    if (src[i] === '\\' && i + 1 < src.length && '\\`*_~|#-.'.includes(src[i + 1])) {
      flushRaw()
      segments.push({ kind: 'lit', v: src[i + 1] })
      i += 2
      continue
    }
    if (src[i] === '`') {
      let run = 0
      while (src[i + run] === '`') run += 1
      const close = src.indexOf('`'.repeat(run), i + run)
      if (close >= 0) {
        flushRaw()
        let code = src.slice(i + run, close)
        if (code.length >= 2 && code[0] === ' ' && code[code.length - 1] === ' ' && code.trim() !== '') code = code.slice(1, -1)
        segments.push({ kind: 'code', v: code })
        i = close + run
        continue
      }
    }
    buf += src[i]
    i += 1
  }
  flushRaw()
  const nodes: Inline[] = []
  for (const seg of segments) {
    if (seg.kind === 'code') nodes.push({ k: 'code', v: seg.v })
    else if (seg.kind === 'lit') nodes.push({ k: 'text', v: seg.v })
    else nodes.push(...parseEmphasis(seg.v))
  }
  // merge consecutive plain-text nodes so an escaped mark rejoins its neighbours
  const out: Inline[] = []
  for (const n of nodes) {
    const prev = out[out.length - 1]
    if (n.k === 'text' && prev && prev.k === 'text') prev.v += n.v
    else out.push(n)
  }
  return out
}

function parseEmphasis(text: string): Inline[] {
  // Order: strong (** or __), em (* or _), del (~~). Recursive over the captured inner text. An underscore mark
  // must not touch a word character (CommonMark): `snake_case_id` and `prj_a ... prj_b` are not italic.
  const patterns: Array<{ k: 'strong' | 'em' | 'del'; re: RegExp }> = [
    { k: 'strong', re: /\*\*(?=\S)([\s\S]*?\S)\*\*/ },
    { k: 'strong', re: /(?<!\w)__(?=\S)([\s\S]*?\S)__(?!\w)/ },
    { k: 'del', re: /~~(?=\S)([\s\S]*?\S)~~/ },
    { k: 'em', re: /\*(?=\S)([^*]*?\S)\*/ },
    { k: 'em', re: /(?<!\w)_(?=\S)([^_]*?\S)_(?!\w)/ },
  ]
  let best: { idx: number; len: number; k: 'strong' | 'em' | 'del'; inner: string } | null = null
  for (const p of patterns) {
    const m = p.re.exec(text)
    if (m && (best === null || m.index < best.idx)) best = { idx: m.index, len: m[0].length, k: p.k, inner: m[1] }
  }
  if (best === null) return text === '' ? [] : [{ k: 'text', v: text }]
  const out: Inline[] = []
  if (best.idx > 0) out.push({ k: 'text', v: text.slice(0, best.idx) })
  out.push({ k: best.k, v: parseEmphasis(best.inner) })
  out.push(...parseEmphasis(text.slice(best.idx + best.len)))
  return out
}

export type RenderText = (s: string) => ReactNode

/** `/p/prj_<12 hex>` as a whole word: not glued to a word, path, address or longer id. */
const PROJECT_LINK = /(?<![\w/:.@-])\/p\/(prj_[0-9a-f]{12})(?![\w/-])/g

/** One plain-text run: project links become router Links, the rest goes through `renderText` (when given). */
function renderPlain(text: string, keyer: () => number, rt?: RenderText): ReactNode {
  const out: ReactNode[] = []
  let last = 0
  const plain = (s: string): void => {
    if (s !== '') out.push(<Fragment key={keyer()}>{rt ? rt(s) : s}</Fragment>)
  }
  for (const m of text.matchAll(PROJECT_LINK)) {
    plain(text.slice(last, m.index))
    out.push(
      <Link key={keyer()} to={projectRoute(m[1])}>
        Open the project
      </Link>,
    )
    last = (m.index ?? 0) + m[0].length
  }
  if (last === 0) return rt ? rt(text) : text
  plain(text.slice(last))
  return out
}

function renderInline(nodes: Inline[], keyer: () => number, rt?: RenderText): ReactNode[] {
  return nodes.map((n): ReactNode => {
    const key = keyer()
    if (n.k === 'text') return <Fragment key={key}>{renderPlain(n.v, keyer, rt)}</Fragment>
    if (n.k === 'code')
      return (
        <code key={key} className="md-code">
          {n.v}
        </code>
      )
    const inner = renderInline(n.v, keyer, rt)
    if (n.k === 'strong') return <strong key={key}>{inner}</strong>
    if (n.k === 'em') return <em key={key}>{inner}</em>
    return <del key={key}>{inner}</del>
  })
}

function renderLines(lines: string[], keyer: () => number, rt?: RenderText): ReactNode[] {
  const out: ReactNode[] = []
  lines.forEach((line, idx) => {
    if (idx > 0) out.push(<br key={`br-${keyer()}`} />)
    out.push(...renderInline(parseInline(line), keyer, rt))
  })
  return out
}

function renderListItems(items: MdListItem[], keyer: () => number, rt?: RenderText): ReactNode[] {
  return items.map((it) => {
    const key = keyer()
    const kids = it.children.length
      ? it.ordered
        ? <ol className="md-l">{renderListItems(it.children, keyer, rt)}</ol>
        : <ul className="md-l">{renderListItems(it.children, keyer, rt)}</ul>
      : null
    return (
      <li key={key}>
        {renderLines(it.lines, keyer, rt)}
        {kids}
      </li>
    )
  })
}

function renderBlocks(blocks: MdBlock[], keyer: () => number, rt?: RenderText): ReactNode[] {
  const alignClass: Record<Align, string | undefined> = { '': undefined, c: 'md-ac', r: 'md-ar' }
  return blocks.map((b): ReactNode => {
    const key = keyer()
    switch (b.t) {
      case 'p':
        return (
          <p key={key} className="md-p">
            {renderLines(b.lines, keyer, rt)}
          </p>
        )
      case 'code':
        return (
          <pre key={key} className="md-pre">
            <code>{b.text}</code>
          </pre>
        )
      case 'h': {
        const level = Math.min(6, b.level + 2)
        const Tag = `h${level}` as 'h3' | 'h4' | 'h5' | 'h6'
        return (
          <Tag key={key} className="md-h">
            {renderInline(parseInline(b.text), keyer, rt)}
          </Tag>
        )
      }
      case 'hr':
        return <hr key={key} className="md-hr" />
      case 'quote':
        return (
          <blockquote key={key} className="md-q">
            {renderBlocks(b.blocks, keyer, rt)}
          </blockquote>
        )
      case 'list': {
        const first = b.items[0]
        if (first?.ordered)
          return (
            <ol key={key} className="md-l" start={first.start !== 1 ? first.start : undefined}>
              {renderListItems(b.items, keyer, rt)}
            </ol>
          )
        return (
          <ul key={key} className="md-l">
            {renderListItems(b.items, keyer, rt)}
          </ul>
        )
      }
      case 'table':
        return (
          <div key={key} className="md-tw">
            <table className="md-t">
              <thead>
                <tr>
                  {b.head.map((cell, k) => (
                    <th key={k} className={alignClass[b.aligns[k] ?? '']}>
                      {renderInline(parseInline(cell), keyer, rt)}
                    </th>
                  ))}
                </tr>
              </thead>
              {b.rows.length > 0 && (
                <tbody>
                  {b.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, k) => (
                        <td key={k} className={alignClass[b.aligns[k] ?? '']}>
                          {renderInline(parseInline(cell), keyer, rt)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        )
    }
  })
}

/** Hold the streamed text's last line when it would re-shape once the next line arrives: an
 *  unfinished table row, or a header whose separator has not come yet (chat_markdown.js hold). */
export function holdStreaming(value: string): string {
  const t = normal(value)
  const lines = t.split('\n')
  const finished = t.endsWith('\n')
  if (finished) lines.pop()
  const inFence = (upto: number): boolean => fenceAt(lines.slice(0, upto).join('\n')) !== ''
  let held = false
  if (!finished && lines.length > 0 && tableShaped(lines[lines.length - 1]) && !inFence(lines.length - 1)) {
    lines.pop()
    held = true
  }
  if (finished || held) {
    const n = lines.length
    if (n > 0 && tableShaped(lines[n - 1]) && (n === 1 || !tableShaped(lines[n - 2])) && !inFence(n - 1)) {
      lines.pop()
      held = true
    }
  }
  if (!held) return t
  return lines.length === 0 ? '' : lines.join('\n') + '\n'
}

/** One line with its marks (code, bold), for a title or a choice: no block around it. */
export function MarkedLine({ text }: { text: string }): ReactElement {
  let n = 0
  return <>{renderInline(parseInline(text), () => (n += 1))}</>
}

/** Render a model reply as formatted React. `streaming` holds the reshaping tail; `renderText` decorates plain-text
 *  runs only (never code); `className` adds a type scale such as `md-doc` for a whole document. */
export function Markdown({
  text,
  streaming,
  renderText,
  className,
}: {
  text: string
  streaming?: boolean
  renderText?: RenderText
  className?: string
}): ReactElement {
  const source = streaming ? holdStreaming(text) : normal(text)
  let n = 0
  const keyer = (): number => (n += 1)
  return <div className={className ? `md ${className}` : 'md'}>{renderBlocks(parseBlocks(source), keyer, renderText)}</div>
}
