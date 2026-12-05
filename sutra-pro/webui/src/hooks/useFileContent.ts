import { useCallback, useEffect, useState } from 'react'
import { fetchFileContent, type FileContent } from '../api/projectContext'

export type FileContentState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: FileContent }
  | { status: 'error'; message: string }

export interface UseFileContent {
  state: FileContentState
  /** Read the file again (the "Try again" after a refusal). */
  reload: () => void
}

/** One project file's own text (D515, GET /api/teams/{dept}/files/{fid}/content).
 *
 *  A read, so it costs no model quota and needs no token. `idle` until
 *  there is a project team and a file to read; then loading, then ready, or error with the
 *  server's own sentence — an image or a PDF is refused in words (422), and a row that is
 *  not this project's, a dot-name or a credential-shaped name is the same plain 404 as a
 *  missing file. Nothing is ever invented in its place.
 *
 *  Pass `enabled: false` for a row whose text the server would refuse anyway (an image, a
 *  PDF, a row that is gone) — the call is not made and the state stays `idle`. */
export function useFileContent(
  dept: string | null,
  file: { id: string; name: string } | null,
  enabled = true,
): UseFileContent {
  const [state, setState] = useState<FileContentState>({ status: 'idle' })
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  const id = file?.id ?? ''
  const name = file?.name ?? ''

  useEffect(() => {
    if (!id || !enabled) {
      setState({ status: 'idle' })
      return
    }
    if (!dept) {
      setState({ status: 'loading' }) // the team is still being resolved
      return
    }
    let alive = true
    setState({ status: 'loading' })
    void fetchFileContent(dept, id)
      .then((data) => {
        if (alive) setState({ status: 'ready', data })
      })
      .catch((err: unknown) => {
        if (!alive) return
        setState({
          status: 'error',
          message: err instanceof Error && err.message ? err.message : 'That file could not be read.',
        })
      })
    return () => {
      alive = false
    }
  }, [dept, id, name, enabled, tick])

  return { state, reload }
}
