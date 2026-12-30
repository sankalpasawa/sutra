/** The Files tab's real files, and the text of one of them.
 *
 *  The rows come from the project's own file list — GET /api/teams/{dept}/files
 *  (sutra_app/orchestrator/api/project_context.py:125, FilesOut in
 *  sutra_app/orchestrator/project_files.py) — mapped here into the tree's
 *  `ProjectFile` shape. Nothing is invented: a project with no file shows none.
 *
 *  A file's TEXT is the server's own: GET /api/teams/{dept}/files/{fid}/content
 *  (D515, project_context.py:129 → ProjectFiles.content). The client names the row,
 *  never a path; the server builds the path from the row, keeps it inside the store,
 *  refuses a dot-name, a credential-shaped name and bytes that are not text, and caps
 *  what it hands back. `fileView` turns that answer into what the viewer shows — or,
 *  when there is genuinely no text to show (the row is gone, or the file is an image
 *  or a PDF Sutra keeps for reference), an honest note saying why instead of a blank
 *  page.
 *
 *  Before D515 the text was scraped out of the context preview's fenced blocks, which
 *  could only ever show what the project happened to be SENDING a model. That reader
 *  is gone: a switched-off file, and a file whose text is too long to be sent, are
 *  both readable here now. */
import type { FileGroup, ProjectFile } from '../../api/types'
import type { CtxFile, FileContent } from '../../api/projectContext'
import { fileKind } from '../../lib/files'

/* ---------------- the rows of the tree ---------------- */

const CODE_EXT = new Set([
  'c', 'cc', 'cjs', 'cpp', 'cs', 'css', 'go', 'h', 'hpp', 'htm', 'html', 'java', 'js', 'json', 'jsx', 'kt',
  'lua', 'm', 'mjs', 'php', 'pl', 'py', 'r', 'rb', 'rs', 'scss', 'sh', 'sql', 'swift', 'toml', 'ts', 'tsx',
  'vue', 'xml', 'yaml', 'yml', 'zsh',
])
const MARKDOWN_EXT = new Set(['md', 'markdown', 'mdx'])

export const extOf = (name: string): string => {
  const at = name.lastIndexOf('.')
  return at > 0 ? name.slice(at + 1).toLowerCase() : ''
}

/** Which heading a file sits under. Only the two groups the file itself proves are
 *  used — a code file by its extension, everything else a document; "results" stays
 *  for files a run writes, which this list does not carry, so nothing is guessed. */
export const groupOf = (name: string): FileGroup => (CODE_EXT.has(extOf(name)) ? 'code' : 'documents')

export function sizeWords(n: number): string {
  if (!Number.isFinite(n) || n < 1024) return `${Math.max(0, Math.round(n || 0))} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

const KIND_WORD: Record<string, string> = { text: 'text', image: 'image', pdf: 'PDF' }

/** The second line of a row: what the server says about the file, never a guess. */
export function metaOf(f: CtxFile): string {
  const bits = [KIND_WORD[f.kind] ?? 'file', sizeWords(f.size)]
  if (f.referenceOnly) bits.push('reference only')
  else if (f.chars > 0) bits.push(`${f.chars.toLocaleString()} characters`)
  if (!f.enabled) bits.push('switched off')
  return bits.join(' · ')
}

/** GET /api/teams/{dept}/files → the tree's rows, in the server's order. */
export const toProjectFiles = (files: CtxFile[]): ProjectFile[] =>
  (files ?? []).map((f) => ({ id: f.id, name: f.name, group: groupOf(f.name), meta: metaOf(f) }))

/* ---------------- the text of one file ---------------- */

/** How a project file's text is drawn: by the shared document viewer (components/ui/FileBody.tsx), never in a frame. */
export type DocKind = 'markdown' | 'table' | 'json' | 'text'

export type Have = 'whole' | 'parts' | 'none'

export interface FileView {
  kind: DocKind
  /** the file's own text, as the content endpoint sends it ('' when there is none to show) */
  text: string
  have: Have
  /** plain words for why the text is partial or missing ('' when it is all there) */
  note: string
}

/** How a file's text is rendered: Markdown for a Markdown file, a table for a CSV / TSV, a tree for JSON, plain text for
 *  everything else. Never a page — a project file's markup is shown as text and never run. */
export function docKindOf(name: string): DocKind {
  if (MARKDOWN_EXT.has(extOf(name))) return 'markdown'
  const k = fileKind(name)
  return k === 'table' || k === 'json' ? k : 'text'
}

/** Why a row has no text to read at all, decided from the project's own file list and
 *  without asking the server: '' when the file can be read. A row that vanished from
 *  the list is gone; an image or a PDF is kept for reference and its text is never
 *  extracted (D440 A5), which is exactly what the endpoint refuses in a sentence. */
export function recordNote(file: CtxFile | undefined): string {
  if (!file) return 'This file is not in the project any more.'
  if (file.referenceOnly) {
    const what = file.kind === 'image' ? 'an image' : file.kind === 'pdf' ? 'a PDF' : 'this kind of file'
    return `Sutra keeps ${what} for reference and does not read its text, so there is nothing to show here.`
  }
  return ''
}

/** Whether this row's text is worth asking the server for (an image or a PDF is not). */
export const canRead = (file: CtxFile | undefined): boolean => recordNote(file) === ''

const cutNote = (c: FileContent): string =>
  `This file is longer than ${(c.maxBytes / 1_000_000).toLocaleString()} MB, so only its first ${c.chars.toLocaleString()} characters are shown.`

/** What the viewer shows for one row of the tree: the file's real text, or the reason
 *  there is none. `file` is the row of GET /api/teams/{dept}/files it was built from;
 *  `content` is what GET /api/teams/{dept}/files/{fid}/content answered, or null while
 *  there is none (not read yet, or refused — the caller shows the server's own words
 *  for a refusal). */
export function fileView(name: string, file: CtxFile | undefined, content: FileContent | null): FileView {
  const kind = docKindOf(name)
  const said = recordNote(file)
  if (said) return { kind, text: '', have: 'none', note: said }
  if (!content) return { kind, text: '', have: 'none', note: '' }
  return {
    kind,
    text: content.text,
    have: content.truncated ? 'parts' : 'whole',
    note: content.truncated ? cutNote(content) : '',
  }
}
