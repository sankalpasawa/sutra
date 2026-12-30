import { useMemo } from 'react'
import { checkFiles } from '../../api/newProject'
import { useKept } from '../../lib/keptRequest'

export interface RequestFiles {
  /** Every chosen file, and why it cannot go along, in a few words ('' when it can). */
  list: ReadonlyArray<{ file: File; problem: string }>
  /** Those that can go. */
  good: File[]
  add: (files: File[]) => void
  remove: (index: number) => void
  clear: () => void
}

const NONE: File[] = []
const same = (a: File, b: File): boolean => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified
/** The files of a request, in the box of `project`. They wait there until it is sent: only then is it known which project they belong to, and so how
 *  many can go along (`most`). A file that is chosen twice stands there once. */
export function useRequestFiles(project: string, most?: number): RequestFiles {
  const [files, setFiles] = useKept(project, 'files', NONE)
  return useMemo(() => {
    const problems = checkFiles(files, most)
    const list = files.map((file, i) => ({ file, problem: problems[i] }))
    return {
      list,
      good: list.filter((f) => !f.problem).map((f) => f.file),
      add: (more) => more.length > 0 && setFiles((now) => more.reduce((all, f) => (all.some((x) => same(x, f)) ? all : [...all, f]), now)),
      remove: (index) => setFiles((now) => now.filter((_, i) => i !== index)),
      clear: () => setFiles(NONE),
    }
  }, [files, setFiles, most])
}
