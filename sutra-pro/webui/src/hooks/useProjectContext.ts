import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fetchContext,
  fetchFiles,
  fetchInstructions,
  fetchMemory,
  resolveDept,
  type ContextPreview,
  type FilesView,
  type Instructions,
  type Memory,
} from '../api/projectContext'

export interface ProjectContextData {
  files: FilesView
  instructions: Instructions
  memory: Memory
  context: ContextPreview
}

export type ProjectContextState =
  | { status: 'loading' }
  | { status: 'ready'; dept: string; data: ProjectContextData }
  | { status: 'error'; message: string }

export interface UseProjectContext {
  state: ProjectContextState
  /** The resolved team/dept id once known — the argument every write takes. */
  dept: string | null
  /** Re-read all four of the project's context sections. */
  reload: () => void
}

/** A project's context (files, instructions, memory and the preview of what a chat
 *  and a run are given). Resolves the team/dept id from the run, then reads the four
 *  /api/teams/{dept}/* routes — loading, then ready, or error with nothing shown (never
 *  sample data). */
export function useProjectContext(detail: { id: string; deptId?: string }): UseProjectContext {
  const [state, setState] = useState<ProjectContextState>({ status: 'loading' })
  // the resolved dept, remembered per project id so a reload does not re-resolve and a
  // new project never reuses the previous one's team
  const deptRef = useRef<{ id: string; dept: string } | null>(null)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])
  const id = detail.id
  const explicitDept = detail.deptId
  const known = deptRef.current?.id === id ? deptRef.current.dept : null

  useEffect(() => {
    let alive = true
    if (known === null) setState({ status: 'loading' })
    ;(async () => {
      try {
        const dept = known ?? (await resolveDept({ id, deptId: explicitDept }))
        if (!alive) return
        deptRef.current = { id, dept }
        const [files, instructions, memory, context] = await Promise.all([
          fetchFiles(dept),
          fetchInstructions(dept),
          fetchMemory(dept),
          fetchContext(dept),
        ])
        if (alive) setState({ status: 'ready', dept, data: { files, instructions, memory, context } })
      } catch (err: unknown) {
        if (!alive) return
        // a failed refresh keeps what is shown; only a first load turns into an error
        setState((prev) =>
          prev.status === 'ready'
            ? prev
            : { status: 'error', message: err instanceof Error ? err.message : 'Could not read this project’s files and memory' },
        )
      }
    })()
    return () => {
      alive = false
    }
  }, [id, explicitDept, tick])

  return { state, dept: deptRef.current?.id === id ? deptRef.current.dept : null, reload }
}
