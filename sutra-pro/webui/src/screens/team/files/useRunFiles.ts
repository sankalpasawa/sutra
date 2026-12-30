import { useMemo } from 'react'
import { fetchFiles } from '../../../api/projectContext'
import type { CtxFile } from '../../../api/projectContext'
import { fetchReceipts, testsOf } from '../../../api/teamDocs'
import type { Receipt, TestRun } from '../../../api/teamDocs'
import { fetchFileList, fetchGroups } from '../../../api/teamResult'
import type { DocRow, FileList } from '../../../api/teamResult'
import { fetchBoard } from '../../../api/teamRun'
import type { BoardQuestion } from '../../../api/teamRun'
import { useRun } from '../RunContext'
import { useRead } from '../../../hooks/useRead'
import { stampOf } from '../side/words'
import { fileTree } from './fileTree'
import type { FileTree } from './fileTree'

export interface RunFiles {
  tree: FileTree
  /** The files as the run lists them. */
  list: FileList
  /** What you gave the project. */
  yours: CtxFile[]
  /** The documents of the run, with the copies it kept of each. */
  docs: DocRow[]
  /** The test runs of the engine; null when it recorded none. */
  tests: TestRun | null
  /** Every check that ran, for what belongs to one file. */
  receipts: Receipt[]
  /** What the workflows asked each other. */
  questions: BoardQuestion[]
}

/** Everything that the Files tab lists of one run, as the server gives it. A read beside the list of files that fails leaves its own rows out and nothing else. */
export async function readRunFiles(deptId: string, run: string | undefined): Promise<Omit<RunFiles, 'tree'>> {
  const [list, groups, receipts, questions, yours] = await Promise.all([
    fetchFileList(deptId, run),
    fetchGroups(deptId, run).catch(() => null),
    fetchReceipts(deptId, run).catch(() => null),
    fetchBoard(deptId, run).catch(() => []),
    fetchFiles(deptId).catch(() => null),
  ])
  return { list, docs: groups?.docs ?? [], tests: receipts && testsOf(receipts), receipts: receipts ?? [], questions, yours: yours?.files ?? [] }
}

/** The files of the run of this page. They are read when the tab opens and whenever the run moves on. */
export function useRunFiles(): { files: RunFiles | null; failed: { error: unknown } | null; again: () => void } {
  const { deptId, run, state, nest } = useRun()
  const { read, again } = useRead(() => readRunFiles(deptId, run), `${deptId}|${run ?? ''}|${stampOf(state)}`)
  const files = useMemo(() => (read.status === 'ready' ? { ...read.data, tree: fileTree(nest, read.data.list, state) } : null), [read, nest, state])
  return { files, failed: read.status === 'failed' ? read : null, again }
}
