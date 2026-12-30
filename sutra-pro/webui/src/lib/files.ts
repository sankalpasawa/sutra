/** What a file is, from its name alone, and a table's cells from its text. Every viewer of the app asks here. */

export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
export const extOf = (path: string): string => /\.([a-z0-9]+)$/.exec(baseName(path).toLowerCase())?.[1] ?? ''

/** How a file is shown. `frame`: a built page in a sandboxed frame; `image`: its bytes as a picture; `markdown`: a written page; the rest are text. */
export type FileKind = 'frame' | 'image' | 'markdown' | 'text' | 'code' | 'table' | 'json' | 'download'

const KINDS: ReadonlyArray<readonly [FileKind, readonly string[]]> = [
  ['markdown', ['md', 'markdown']],
  ['frame', ['html', 'htm']],
  ['image', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']],
  ['text', ['txt', 'log']],
  ['code', ['py', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'sh', 'rb', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'css', 'sql', 'yaml', 'yml', 'toml', 'ini']],
  ['table', ['csv', 'tsv']],
  ['json', ['json']],
]
export const fileKind = (path: string): FileKind => KINDS.find(([, ext]) => ext.includes(extOf(path)))?.[0] ?? 'download'

/** Whether a page has a script that does something: one that only holds data draws nothing. */
export const hasScripts = (html: string): boolean => /<script\b(?![^>]*\btype\s*=\s*["']?[\w/+.-]*json)/i.test(html)

/** CSV / TSV: quoted fields may hold the separator, new lines and doubled quotes. null when it does not parse (a quote that never ends). */
export function parseTable(text: string, sep: string): { head: string[]; rows: string[][] } | null {
  const out: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const endField = (): void => {
    row.push(field)
    field = ''
  }
  const endRow = (): void => {
    endField()
    out.push(row)
    row = []
  }
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') {
        field += '"'
        i += 1
      } else quoted = false
    } else if (c === '"' && field === '') quoted = true
    else if (c === sep) endField()
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1
      endRow()
    } else field += c
  }
  if (quoted) return null
  if (field !== '' || row.length) endRow()
  const [head, ...rows] = out.filter((r) => !(r.length === 1 && r[0] === ''))
  return head ? { head, rows } : null
}
