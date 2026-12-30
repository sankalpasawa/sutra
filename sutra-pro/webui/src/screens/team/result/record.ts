import { RENDER_CAP } from '../../../api/teamResult'
import type { MainResult, RunFile, RunRecord } from '../../../api/teamResult'
import { extOf, fileKind } from '../../../lib/files'
import { pageAmong } from '../files/fileTree'
import { several } from '../../../lib/words'

/** The main result of a run that ran no program: the file of its own kind of result when exactly one has it, else its page, else its only file, else none
 *  stands out. */
export function mainFile(rows: readonly RunFile[], outputType: string): RunFile | null {
  const own = outputType ? rows.filter((r) => r.type === outputType) : []
  return own.length === 1 ? own[0]! : pageAmong(rows) ?? (rows.length === 1 ? rows[0]! : null)
}

/** How the copy of what a program made is shown, from the file itself: its ending, its size and whether it is text. */
export type CopyKind = 'markdown' | 'page' | 'drawing' | 'picture' | 'table' | 'json' | 'log' | 'text' | 'none'

export function copyKind(main: MainResult | null): CopyKind {
  if (!main || !main.copied) return 'none'
  const kind = fileKind(main.path), small = main.size <= RENDER_CAP
  if (!main.text) return kind === 'image' && extOf(main.path) !== 'svg' ? 'picture' : 'none'
  if (kind === 'markdown' || kind === 'table' || kind === 'json') return kind
  if (kind === 'frame') return small ? 'page' : 'text'
  if (kind === 'image') return small ? 'drawing' : 'text'
  return extOf(main.path) === 'log' ? 'log' : 'text'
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

/** "1 file created, nothing else changed". */
export function changeLine(rec: RunRecord): string {
  const some = ([['created', rec.created.length], ['changed', rec.changed.length], ['deleted', rec.deleted.length]] as const).filter(([, n]) => n > 0)
  if (!some.length) return 'Nothing in the folder changed.'
  const said = some.map(([word, n]) => `${several(n, 'file')} ${word}`).join(', ')
  return `${said}${some.length === 1 ? ', nothing else changed' : ''}${rec.filesTruncated ? ' (the list is cut short)' : ''}.`
}
