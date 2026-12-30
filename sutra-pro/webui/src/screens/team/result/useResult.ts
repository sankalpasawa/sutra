import { fetchOutbox } from '../../../api/teamDocs'
import type { Outbox } from '../../../api/teamDocs'
import { fetchFileList, fetchGroups } from '../../../api/teamResult'
import type { FileList, RealRun, RunFile } from '../../../api/teamResult'
import { resultsOf } from '../files/fileTree'
import { useRun } from '../RunContext'
import { isSend } from '../run/standing'
import { useRead } from '../../../hooks/useRead'
import { stampOf } from '../side/words'
import { mainFile } from './record'

/** What a run came to: messages that wait for your yes or went out, a program that ran, one main file with the others beside it, or several files side by side. */
export type Result = { kind: 'send'; box: Outbox } | { kind: 'program'; runs: RealRun[] } | { kind: 'file'; file: RunFile; others: RunFile[]; files: FileList } | { kind: 'files'; files: RunFile[] }

export function useResult(): { result: Result | null; failed: { error: unknown } | null; again: () => void } {
  const { deptId, run, state } = useRun()
  const { read, again } = useRead(async (): Promise<Result> => {
    const [files, groups, box] = await Promise.all([fetchFileList(deptId, run), fetchGroups(deptId, run).catch(() => null), fetchOutbox(deptId, run, run ?? state.runId)])
    if (box && (isSend(state) || box.real)) return { kind: 'send', box }
    if (groups?.runs.length) return { kind: 'program', runs: groups.runs }
    const made = resultsOf(files.deliverables, state.docsetFiles), file = mainFile(made, groups?.main ?? '')
    return file ? { kind: 'file', file, others: made.filter((f) => f !== file), files } : { kind: 'files', files: made }
  }, `${deptId}|${run ?? ''}|${stampOf(state)}`)
  return { result: read.status === 'ready' ? read.data : null, failed: read.status === 'failed' ? read : null, again }
}
