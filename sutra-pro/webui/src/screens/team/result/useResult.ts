import { fetchOutbox } from '../../../api/teamDocs'
import type { Outbox } from '../../../api/teamDocs'
import { fetchFileList, fetchGroups } from '../../../api/teamResult'
import type { FileList, RealRun, RunFile } from '../../../api/teamResult'
import { useRun } from '../RunContext'
import { isSend } from '../run/standing'
import { useRead } from '../side/useRead'
import { stampOf } from '../side/words'
import { mainFile } from './record'

/** What a run came to: messages that wait for your yes or went out, a program that ran, one main file, or several files side by side. */
export type Result = { kind: 'send'; box: Outbox } | { kind: 'program'; runs: RealRun[] } | { kind: 'file'; file: RunFile; files: FileList } | { kind: 'files'; files: FileList } | { kind: 'none' }

export function useResult(): { result: Result | null; failed: boolean; again: () => void } {
  const { deptId, run, state } = useRun()
  const { read, again } = useRead(async (): Promise<Result> => {
    const [files, groups, box] = await Promise.all([fetchFileList(deptId, run), fetchGroups(deptId, run).catch(() => null), fetchOutbox(deptId, run)])
    if (box && (isSend(state) || box.real)) return { kind: 'send', box }
    if (groups?.runs.length) return { kind: 'program', runs: groups.runs }
    const file = mainFile(files, groups?.main ?? '')
    return file ? { kind: 'file', file, files } : files.deliverables.length ? { kind: 'files', files } : { kind: 'none' }
  }, `${deptId}|${run ?? ''}|${stampOf(state)}`)
  return { result: read.status === 'ready' ? read.data : null, failed: read.status === 'failed', again }
}
