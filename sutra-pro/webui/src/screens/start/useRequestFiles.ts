import { useMemo } from 'react'
import { checkFiles } from '../../api/newProject'
import { useKept } from '../../lib/keptRequest'

export interface RequestFiles {
  /** Every chosen file, and why it cannot go along ('' when it can). */
  list: ReadonlyArray<{ file: File; problem: string }>
  /** Those that can go. */
  good: File[]
  add: (files: File[]) => void
  remove: (index: number) => void
}

const NONE: File[] = []
/** The files of a request, in the box of `project`. They wait there until it is sent: only then is it known which project they belong to. */
export function useRequestFiles(project: string): RequestFiles {
  const [files, setFiles] = useKept(project, 'files', NONE)
  return useMemo(() => {
    const problems = checkFiles(files)
    const list = files.map((file, i) => ({ file, problem: problems[i] }))
    return {
      list,
      good: list.filter((f) => !f.problem).map((f) => f.file),
      add: (more) => more.length > 0 && setFiles((now) => [...now, ...more]),
      remove: (index) => setFiles((now) => now.filter((_, i) => i !== index)),
    }
  }, [files, setFiles])
}
