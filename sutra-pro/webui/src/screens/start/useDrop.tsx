import { useMemo, useState } from 'react'
import type { DragEvent, ReactElement } from 'react'
import { hasFiles } from '../../api/newProject'
import { useHere } from '../../hooks/useHere'
import { FOLDER_NEEDS_DESKTOP, FOLDER_NOT_READ, countFiles, desktopPathReader, dragKind, readDrop } from './folderDrop'
import type { DragKind } from './folderDrop'

const leftOut = (names: string[]): string => (names.length === 0 ? '' : `${names.join(', ').replace(/, ([^,]*)$/, ' and $1')} ${names.length === 1 ? 'was' : 'were'} left out: a project has one folder.`)

/** A page that takes what is dropped anywhere on it: files, and in the desktop app a folder. Of several folders the first counts, and `left` says which were
 *  left out. `folder` says what a folder becomes here; `said` is the first note, from the page that took the drop. */
export function useDrop(onFiles: (files: File[]) => void, onFolder: (path: string, count: number | null, left: string) => void, folder: string, said = ''): {
  /** What happened to a dropped folder, '' when there is nothing to say. */
  note: string
  on: { onDragEnter: (e: DragEvent) => void; onDragOver: (e: DragEvent) => void; onDragLeave: (e: DragEvent) => void; onDrop: (e: DragEvent) => void }
  /** What lies over the page while something is dragged over it. */
  sign: ReactElement | null
} {
  const readPath = useMemo(() => desktopPathReader(), [])
  const here = useHere()
  const [over, setOver] = useState<DragKind | null>(null)
  const [note, setNote] = useState(said)

  const onDragOver = (e: DragEvent): void => {
    const kind = dragKind(e.dataTransfer)
    if (!kind) return
    e.preventDefault() // without it the browser opens the file
    setNote('')
    setOver(readPath ? kind : 'files') // in a browser the path of a folder cannot be read
  }
  const onDrop = (e: DragEvent): void => {
    if (!hasFiles(e.dataTransfer)) return
    e.preventDefault()
    setOver(null)
    const { files, folders } = readDrop(e.dataTransfer) // at once: the browser empties the drop when this handler returns
    onFiles(files)
    const [first, ...others] = folders
    if (!first) return
    const path = readPath?.(first.file)
    if (!path) return setNote(readPath ? FOLDER_NOT_READ : FOLDER_NEEDS_DESKTOP)
    setNote(`Counting the files in ${first.file.name}…`)
    void countFiles(first.entry).then((count) => {
      if (!here.current) return
      const left = leftOut(others.map((f) => f.file.name))
      setNote(left)
      onFolder(path, count, left)
    })
  }
  return {
    note,
    on: { onDragEnter: onDragOver, onDragOver, onDragLeave: (e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null), onDrop },
    sign: over && (
      <div className="st-drop" role="status">
        <b>{over === 'files' ? 'Drop them to take them along' : 'Drop it here'}</b>
        <span className="k-m">{over === 'files' ? 'Your own files stay where they are.' : `${folder} A file goes along with your request.`}</span>
      </div>
    ),
  }
}
