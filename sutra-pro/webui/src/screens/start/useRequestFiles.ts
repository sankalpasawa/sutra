import { useMemo, useState } from 'react'
import { checkFiles } from '../../api/newProject'

export interface RequestFiles {
  /** Every chosen file, and why it cannot go along ('' when it can). */
  list: ReadonlyArray<{ file: File; problem: string }>
  /** Those that can go. */
  good: File[]
  add: (files: File[]) => void
  remove: (index: number) => void
  clear: () => void
}

/** The files of a request. They wait in the page until it is sent: only then is it known which project they belong to. */
export function useRequestFiles(first: File[] = []): RequestFiles {
  const [files, setFiles] = useState(first)
  return useMemo(() => {
    const problems = checkFiles(files)
    const list = files.map((file, i) => ({ file, problem: problems[i] }))
    return {
      list,
      good: list.filter((f) => !f.problem).map((f) => f.file),
      add: (more) => more.length > 0 && setFiles((now) => [...now, ...more]),
      remove: (index) => setFiles((now) => now.filter((_, i) => i !== index)),
      clear: () => setFiles([]),
    }
  }, [files])
}
