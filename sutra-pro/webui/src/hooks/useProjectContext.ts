import { useCallback, useEffect, useState } from 'react'
import {
  fetchContext,
  fetchFiles,
  fetchInstructions,
  fetchMemory,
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
  | { status: 'ready'; data: ProjectContextData }
  | { status: 'error'; message: string }

export interface UseProjectContext {
  state: ProjectContextState
  /** Re-read all four of the project's context sections. */
  reload: () => void
}

/** What a team knows before it begins: its files, its rules, what it remembers, and the text that is made of them (`/api/teams/{dept}/*`). Loading, then
 *  ready, or an error with nothing shown. A refresh that fails keeps what is shown. */
export function useProjectContext(dept: string): UseProjectContext {
  const [state, setState] = useState<ProjectContextState>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => setState({ status: 'loading' }), [dept])
  useEffect(() => {
    let alive = true
    Promise.all([fetchFiles(dept), fetchInstructions(dept), fetchMemory(dept), fetchContext(dept)]).then(
      ([files, instructions, memory, context]) => alive && setState({ status: 'ready', data: { files, instructions, memory, context } }),
      (err: unknown) => {
        if (alive) setState((prev) => (prev.status === 'ready' ? prev : { status: 'error', message: err instanceof Error ? err.message : 'What the team knows could not be read.' }))
      },
    )
    return () => {
      alive = false
    }
  }, [dept, tick])

  return { state, reload }
}
