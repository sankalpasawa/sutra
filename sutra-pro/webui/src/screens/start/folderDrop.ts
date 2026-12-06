import { NAME_CHARS, FOLDER_CHARS, filesOf, hasFiles } from '../../api/newProject'

/** Dropping a folder on Start (deck screen 09): what a drag carries, how a dropped folder is told from a file, where its path comes from
 *  (the desktop app only), and the one address that carries it to the New project page. Plain functions, no React, so each branch is
 *  proven on its own with a fake DataTransfer and a fake bridge. */

/** The sentence a dropped folder gets in a browser, which cannot give the page a folder's location. */
export const FOLDER_NEEDS_DESKTOP = 'Folders can be started from the desktop app.'
/** When the desktop app could not say where a dropped folder is (the drop was not a folder on disk). */
export const FOLDER_NOT_READ = 'That folder could not be read. Choose it on the New project page instead.'
/** The footer hint: shown only where a folder drop works. */
export const FOLDER_HINT = 'Drop a folder anywhere to start from what you have.'

export type DragKind = 'files' | 'folder'

/** The desktop app's way from a dropped File to its absolute path (desktop/src/preload.js: window.sutraDesktop.pathForFile, which is
 *  Electron's webUtils.getPathForFile). null in a browser: the page cannot learn where a dropped file lives, so it cannot start a folder. */
export function desktopPathReader(host: unknown = typeof window === 'undefined' ? undefined : window): ((file: File) => string) | null {
  const bridge = host !== null && (typeof host === 'object' || typeof host === 'function') ? (host as { sutraDesktop?: unknown }).sutraDesktop : undefined
  if (bridge === null || typeof bridge !== 'object') return null
  const read = (bridge as { pathForFile?: unknown }).pathForFile
  if (typeof read !== 'function') return null
  return (file) => {
    try {
      const path: unknown = read.call(bridge, file)
      return typeof path === 'string' ? path.trim() : ''
    } catch {
      return ''
    }
  }
}

/** What an ongoing drag will be, before it lands. A page may not look inside a drag until the drop, but a folder is the one file item with
 *  no type (a file of a kind the system does not know has none either, which is why the drop decides for good). null: not files at all. */
export function dragKind(transfer: unknown): DragKind | null {
  if (!hasFiles(transfer)) return null
  const items = Array.from((transfer as DataTransfer).items ?? [])
  return items.some((i) => i.kind === 'file' && i.type === '') ? 'folder' : 'files'
}

export interface DroppedFolder {
  /** The folder as a File (what `pathForFile` takes). */
  file: File
  /** The folder's listing, when the browser lets the page read it. */
  entry: FileSystemDirectoryEntry
}

export interface Dropped {
  folders: DroppedFolder[]
  files: File[]
}

/** Sort one drop into folders and files. Synchronous on purpose: the browser empties the drop's data store when the handler returns. */
export function readDrop(transfer: unknown): Dropped {
  const out: Dropped = { folders: [], files: [] }
  if (transfer === null || typeof transfer !== 'object') return out
  const items = Array.from((transfer as DataTransfer).items ?? [])
  let sawItem = false
  for (const item of items) {
    if (!item || item.kind !== 'file') continue
    sawItem = true
    const file = typeof item.getAsFile === 'function' ? item.getAsFile() : null
    let entry: FileSystemEntry | null = null
    try {
      entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null
    } catch {
      entry = null
    }
    if (entry?.isDirectory && file) out.folders.push({ file, entry: entry as FileSystemDirectoryEntry })
    else if (file) out.files.push(file)
  }
  if (!sawItem) out.files.push(...(filesOf(transfer) ?? []))
  return out
}

/** The folder's own name from its path: the last part, either kind of slash, a trailing slash ignored. */
export function folderBasename(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts.length ? parts[parts.length - 1]! : ''
}

/** How many entries of a folder are read before the count is given up (a folder with a build tree in it is not worth the wait). */
export const COUNT_CAP = 5000
const COUNT_WAIT_MS = 2500

/** The files inside a dropped folder, subfolders included, or null when the listing cannot be read, is longer than COUNT_CAP, or takes more
 *  than a couple of seconds: an honest "unknown" is better than a wrong number. */
export function countFiles(root: FileSystemDirectoryEntry): Promise<number | null> {
  let seen = 0
  const readAll = (dir: FileSystemDirectoryEntry): Promise<number> =>
    new Promise((resolve, reject) => {
      const reader = dir.createReader()
      let files = 0
      const subs: FileSystemDirectoryEntry[] = []
      const next = (): void => {
        reader.readEntries((batch) => {
          if (batch.length === 0) {
            Promise.all(subs.map(readAll)).then((counts) => resolve(counts.reduce((a, b) => a + b, files)), reject)
            return
          }
          seen += batch.length
          if (seen > COUNT_CAP) {
            reject(new Error('too many entries'))
            return
          }
          for (const e of batch) {
            if (e.isDirectory) subs.push(e as FileSystemDirectoryEntry)
            else files += 1
          }
          next()
        }, reject)
      }
      next()
    })
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), COUNT_WAIT_MS)
  })
  return Promise.race([readAll(root).catch(() => null), wait]).finally(() => clearTimeout(timer))
}

/** The New project page for a dropped folder: `/new?folder=<path>&name=<folder name>` (+ `&files=<n>` when the listing was readable). */
export function newFolderRoute(path: string, count: number | null): string {
  const q = new URLSearchParams({ folder: path, name: folderBasename(path) })
  if (count !== null) q.set('files', String(count))
  return `/new?${q.toString()}`
}

export interface FolderSeed {
  folder: string
  name: string
  /** the files in it, or null when the drop could not say */
  files: number | null
}

/** Read the address `newFolderRoute` builds. null for no folder (or an empty or over-long one); a name that is missing is the folder's own,
 *  and is cut to what a project name may be. A count that is not a whole number is no count. */
export function folderSeed(search: string): FolderSeed | null {
  const q = new URLSearchParams(search)
  const folder = (q.get('folder') ?? '').trim()
  if (!folder || folder.length > FOLDER_CHARS) return null
  const name = ((q.get('name') ?? '').trim() || folderBasename(folder)).slice(0, NAME_CHARS)
  const raw = q.get('files') ?? ''
  const files = /^\d{1,9}$/.test(raw) ? Number(raw) : null
  return { folder, name, files }
}

/** "cafe-site · 24 files": the summary line under the dropped folder's name. */
export function folderSummary(seed: FolderSeed): string {
  if (seed.files === null) return seed.name
  return `${seed.name} · ${seed.files} ${seed.files === 1 ? 'file' : 'files'}`
}
