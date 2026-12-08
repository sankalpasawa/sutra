/** The rules of the Result and Files tabs, pure (no React, no fetch). Ported from the frozen legacy result_view.js / run_result.js:
 *  which file is the main result, which viewer a file gets, and the plain words about a run. */
import { RENDER_CAP } from '../../api/teamResult'
import type { FileList, MainResult, RunFile, RunRecord } from '../../api/teamResult'

const base = (f: string): string => f.split('/').pop() ?? f
const ext = (f: string): string => {
  const m = /\.([a-z0-9]+)$/.exec(base(f).toLowerCase())
  return m ? m[1] : ''
}

const PICTURES: ReadonlySet<string> = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])
/** Only a page a team built is shown in a sandboxed frame. */
const FRAME: ReadonlySet<string> = new Set(['html', 'htm'])
const IMAGE: ReadonlySet<string> = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'])
const TEXT: ReadonlySet<string> = new Set(['txt', 'log'])
const CODE: ReadonlySet<string> = new Set(['py', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'sh', 'rb', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'css', 'sql', 'yaml', 'yml', 'toml', 'ini'])

/** How a file of the run is shown. `frame`: a built page in a sandboxed frame; `image`: an `<img>` of its bytes (FileBody's `FileImage`);
 *  `markdown`: through markdown.tsx; the rest are text. */
export type FileKind = 'frame' | 'image' | 'markdown' | 'text' | 'code' | 'table' | 'json' | 'download'

/** From the file's own extension, never from a guess about what it holds. */
export function fileKind(file: string): FileKind {
  const e = ext(file)
  if (e === 'md' || e === 'markdown') return 'markdown'
  if (FRAME.has(e)) return 'frame'
  if (IMAGE.has(e)) return 'image'
  if (TEXT.has(e)) return 'text'
  if (CODE.has(e)) return 'code'
  if (e === 'csv' || e === 'tsv') return 'table'
  if (e === 'json') return 'json'
  return 'download'
}

/** How the copied main result of a real run is shown, from the file itself: its extension and whether it is text. */
export type ResultKind = 'doc' | 'page' | 'image' | 'picture' | 'table' | 'json' | 'log' | 'text' | 'none'

export function resultKind(main: MainResult | null): ResultKind {
  if (!main || !main.copied) return 'none'
  const e = ext(main.path)
  const small = main.size <= RENDER_CAP
  if (!main.text) return PICTURES.has(e) ? 'picture' : 'none'
  if (e === 'md' || e === 'markdown') return 'doc'
  if (e === 'html' || e === 'htm') return small ? 'page' : 'text'
  if (e === 'svg') return small ? 'image' : 'text'
  if (e === 'csv' || e === 'tsv') return 'table'
  if (e === 'json') return 'json'
  return e === 'log' ? 'log' : 'text'
}

/** No record: the file to show first. The output type's own file when exactly one row has it, else the only row, else the Files list. */
export type Main = { kind: 'file'; row: RunFile } | { kind: 'list' } | { kind: 'none' }

export function pickMain(files: FileList, outputType: string): Main {
  const rows = files.deliverables
  const own = outputType ? rows.filter((r) => r.type === outputType) : []
  if (own.length === 1) return { kind: 'file', row: own[0] }
  if (rows.length === 1) return { kind: 'file', row: rows[0] }
  return rows.length ? { kind: 'list' } : { kind: 'none' }
}

/** One page of a text result: bytes `[from, to)` of its copy. `pages` is how many there are. */
export interface PageSpan {
  pages: number
  from: number
  to: number
}

/** The pages of a text result of `size` bytes, `per` bytes a page, and where page `page` (1-based) lies. The pages tile the file: no byte is in two and none
 *  is in none. `fromEnd` (a log, read from its end) puts the short page FIRST, so the last page, the one a log opens on, is a whole `per` bytes. Pure. */
export function pageSpan(size: number, page: number, per: number, fromEnd: boolean): PageSpan {
  const pages = Math.max(1, Math.ceil(size / per))
  const p = Math.min(Math.max(1, Math.trunc(page) || 1), pages)
  const lead = fromEnd ? size - (pages - 1) * per : per // the bytes of page 1
  const start = (n: number): number => (n <= 1 ? 0 : n > pages ? size : lead + (n - 2) * per)
  return { pages, from: start(p), to: Math.min(size, start(p + 1)) }
}

/** The bytes a character takes in UTF-8. */
const utf8Length = (cp: number): number => (cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4)

/** One part as the engine answers it, cut to the page that ends at byte `to`. The engine cuts a part at the last whole character that fits and starts it at the first
 *  character that begins at or after `offset`, so a page asked for with `PAGE_SLACK` bytes more than it needs holds, at its end, up to three bytes of the next page's
 *  first characters: this drops every character that BEGINS at or after `to`. `next` is the byte after the part's last character. Pure. */
export function cutAt(text: string, next: number, to: number): string {
  let cut = text.length
  let end = next
  while (cut > 0) {
    const low = text.charCodeAt(cut - 1)
    const pair = low >= 0xdc00 && low <= 0xdfff && cut >= 2 && (text.charCodeAt(cut - 2) & 0xfc00) === 0xd800
    const step = pair ? 2 : 1
    const len = utf8Length(text.codePointAt(cut - step) ?? 0)
    if (end - len < to) break // this character begins before `to`: it is the page's own
    end -= len
    cut -= step
  }
  return cut === text.length ? text : text.slice(0, cut)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "27 Nov 2026, 05:20" of a recorded time; '' when it is not one. */
export function when(iso: string): string {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(iso)
  return m && MONTHS[+m[2] - 1] ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}, ${m[4]}:${m[5]}` : ''
}

const n = (x: number, one: string, many?: string): string => `${x.toLocaleString('en-US')} ${x === 1 ? one : many ?? one + 's'}`
export const plural = n

/** "1 file created, nothing else changed". */
export function changeLine(rec: RunRecord): string {
  const parts: Array<[string, number]> = [
    ['created', rec.created.length],
    ['changed', rec.changed.length],
    ['deleted', rec.deleted.length],
  ]
  const some = parts.filter((p) => p[1] > 0)
  if (!some.length) return 'nothing in the folder changed'
  const said = some.map(([w, k]) => `${n(k, 'file')} ${w}`).join(', ')
  return said + (some.length === 1 ? ', nothing else changed' : '') + (rec.filesTruncated ? ' (the list is cut short)' : '')
}

export const baseName = base

/** CSV / TSV (RFC 4180-ish: quoted fields may hold the separator, newlines and doubled quotes). null when it does not parse (an unterminated quote). */
export function parseTable(text: string, sep: string): { head: string[]; rows: string[][] } | null {
  const out: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i += 1
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && field === '') quoted = true
    else if (c === sep) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1
      row.push(field)
      out.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (quoted) return null
  if (field !== '' || row.length) {
    row.push(field)
    out.push(row)
  }
  const rows = out.filter((r) => !(r.length === 1 && r[0] === ''))
  if (!rows.length) return null
  return { head: rows[0], rows: rows.slice(1) }
}

export const WORDS = {
  soon: 'Your result will appear here when the team finishes.',
  noFiles: 'This run produced no files.',
  cantShow: "This file can't be shown here (it may be over 2 MB).",
  noRecord: 'This result is in your folder; its record could not be read here.',
  notCopied: 'This file is larger than 5 MB, so it is not shown here. It is in your folder.',
  notText: 'This kind of file has no preview here. Open it, or show it in its folder.',
  noPreview: 'No preview for this kind of file. Use Download.',
  opening: 'Opening…',
  cutBySize: 'Pages are cut by size, so a line can run on to the next page.',
  partFailed: 'This part of the result could not be read.',
  readingTable: 'Reading the rest of the table…',
} as const
