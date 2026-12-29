import { useMemo, useState } from 'react'
import type { DragEvent } from 'react'
import { hasFiles } from '../../api/newProject'
import { FOLDER_NEEDS_DESKTOP, FOLDER_NOT_READ, countFiles, desktopPathReader, dragKind, readDrop } from './folderDrop'
import type { DragKind } from './folderDrop'

export interface Drop {
  /** What is over the page now. In a browser a folder counts as files: its path cannot be read there. */
  over: DragKind | null
  /** Why a dropped folder could not be used, '' when nothing went wrong. */
  note: string
  on: { onDragEnter: (e: DragEvent) => void; onDragOver: (e: DragEvent) => void; onDragLeave: (e: DragEvent) => void; onDrop: (e: DragEvent) => void }
}

/** A page that takes what is dropped anywhere on it: files, and in the desktop app a folder. */
export function useDrop(onFiles: (files: File[]) => void, onFolder: (path: string, count: number | null) => void): Drop {
  const readPath = useMemo(() => desktopPathReader(), [])
  const [over, setOver] = useState<DragKind | null>(null)
  const [note, setNote] = useState('')

  const onDragOver = (e: DragEvent): void => {
    const kind = dragKind(e.dataTransfer)
    if (!kind) return
    e.preventDefault() // without it the browser opens the file
    setNote('')
    setOver(kind === 'folder' && readPath ? 'folder' : 'files')
  }
  const onDrop = (e: DragEvent): void => {
    if (!hasFiles(e.dataTransfer)) return
    e.preventDefault()
    setOver(null)
    const { files, folders } = readDrop(e.dataTransfer) // at once: the browser empties the drop when this handler returns
    const [folder] = folders
    if (folder && readPath) {
      const path = readPath(folder.file)
      if (path) void countFiles(folder.entry).then((n) => onFolder(path, n))
      else setNote(FOLDER_NOT_READ)
      return
    }
    if (folder) setNote(FOLDER_NEEDS_DESKTOP)
    onFiles(files)
  }
  return {
    over,
    note,
    on: {
      onDragEnter: onDragOver,
      onDragOver,
      onDragLeave: (e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null),
      onDrop,
    },
  }
}
