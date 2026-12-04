import { useCallback, useMemo, useRef, useState } from 'react'
import { LIVE } from '../api/config'
import { ApiError } from '../api/client'
import {
  blockedReason,
  carryRefs,
  fileToBase64,
  MAX_FILE_BYTES,
  promoteToProject,
  uploadAttachment,
  uploadRefusal,
} from '../api/attachments'
import type { ComposerFile, FileCarry } from '../api/attachments'

/** The composer's file chips (old start_files.js + attach_bar.js). Each picked file is stored first
 *  (POST /api/teams/{dept}/attachments, or the org chat's own store with no project) and tracked as
 *  uploading → ready → error; a ready file can be kept with the project. The send carries only the
 *  ready files as `{id, name}` refs, and is blocked all-or-nothing while any file is uploading or
 *  failed.
 *
 *  Uploads are plain stores (no quota), so they run in LIVE; in vite dev / tests (!LIVE) a picked
 *  file goes straight to `ready` with a synthetic id and no network (RULE 1). */
export interface UseAttachments {
  files: ComposerFile[]
  addFiles: (picked: File[]) => void
  removeFile: (key: string) => void
  promote: (key: string) => void
  /** the `{id, name}` references for a send. */
  refs: () => FileCarry[]
  /** '' when the send may go, else why it is held. */
  blocked: () => string
  /** drop every chip (after a successful send). */
  reset: () => void
}

const errText = (err: unknown): string => {
  if (err instanceof ApiError) return uploadRefusal(err.status, err.message)
  return uploadRefusal(undefined, err instanceof Error ? err.message : undefined)
}

export function useAttachments(dept: string): UseAttachments {
  const [files, setFiles] = useState<ComposerFile[]>([])
  const keyRef = useRef(0)

  const patch = useCallback((key: string, over: Partial<ComposerFile>) => {
    setFiles((prev) => prev.map((f) => (f.key === key ? { ...f, ...over } : f)))
  }, [])

  const addFiles = useCallback(
    (picked: File[]) => {
      for (const file of picked) {
        const key = `f-${keyRef.current++}`
        const tooBig = file.size > MAX_FILE_BYTES
        const base: ComposerFile = {
          key,
          name: file.name || 'file',
          size: file.size,
          status: tooBig ? 'error' : 'uploading',
          error: tooBig ? 'This file is larger than the 20 MB limit.' : undefined,
        }
        setFiles((prev) => [...prev, base])
        if (tooBig) continue
        if (!LIVE) {
          // no backend: the chip is ready with a synthetic id, no network.
          patch(key, { status: 'ready', id: `mock-${key}`, kind: 'text' })
          continue
        }
        fileToBase64(file)
          .then((b64) => uploadAttachment(dept, base.name, b64))
          .then((ref) => patch(key, { status: 'ready', id: ref.id, kind: ref.kind, name: ref.name || base.name }))
          .catch((err: unknown) => patch(key, { status: 'error', error: errText(err) }))
      }
    },
    [dept, patch],
  )

  const removeFile = useCallback((key: string) => setFiles((prev) => prev.filter((f) => f.key !== key)), [])

  const promote = useCallback(
    (key: string) => {
      const f = files.find((x) => x.key === key)
      if (!f || f.status !== 'ready' || !f.id || !dept.trim()) return
      if (!LIVE) {
        patch(key, { inProject: true })
        return
      }
      promoteToProject(dept, f.id, f.name)
        .then(() => patch(key, { inProject: true, error: undefined }))
        .catch((err: unknown) => patch(key, { error: err instanceof Error && err.message ? err.message : 'That file could not be added to the project.' }))
    },
    [files, dept, patch],
  )

  const refs = useCallback(() => carryRefs(files), [files])
  const blocked = useCallback(() => blockedReason(files), [files])
  const reset = useCallback(() => setFiles([]), [])

  return useMemo(
    () => ({ files, addFiles, removeFile, promote, refs, blocked, reset }),
    [files, addFiles, removeFile, promote, refs, blocked, reset],
  )
}
