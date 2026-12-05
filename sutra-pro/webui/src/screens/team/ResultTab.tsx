import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { fetchFileList, fetchGroups } from '../../api/teamResult'
import type { FileList, GroupsRead } from '../../api/teamResult'
import { teamRoute } from '../../lib/routes'
import { FileView } from './FileView'
import { RunResult } from './RunResult'
import { pickMain, WORDS } from './result'
import '../../styles/team-result.css'

type Read = { status: 'loading' } | { status: 'ready'; groups: GroupsRead | null; files: FileList | null }

/** The Result tab: the main result of the run. The rule (ported from the frozen result_view.js, never a guess from a file name): a real-run
 *  record, else the output type's own file (or the only file), else the Files list. A run that is still going says so; no state is a blank panel. */
export function ResultTab({ dept, run, live }: { dept: string; run: string | undefined; live: boolean }): ReactElement {
  const [read, setRead] = useState<Read>({ status: 'loading' })

  // read again when the run stops being live: its result is there by then
  useEffect(() => {
    let alive = true
    ;(async () => {
      const groups = await fetchGroups(dept, run).catch(() => null)
      // the files are read only when no real run has a record: the record is the main result
      const files = groups && groups.runs.length ? null : await fetchFileList(dept, run).catch(() => null)
      if (alive) setRead({ status: 'ready', groups, files })
    })()
    return () => {
      alive = false
    }
  }, [dept, run, live])

  if (read.status === 'loading') {
    return (
      <p className="team-none" role="status">
        {WORDS.opening}
      </p>
    )
  }
  const { groups, files } = read
  if (groups && groups.runs.length) return <RunResult dept={dept} run={run} runs={groups.runs} />
  if (!files) {
    return (
      <p className="team-none" role="alert">
        The result could not be read. Try again in a moment.
      </p>
    )
  }
  const main = pickMain(files, groups?.main ?? '')
  if (main.kind === 'file') return <FileView dept={dept} run={run} file={main.row.file} />
  if (main.kind === 'list') {
    return (
      <div className="tr-list">
        <p className="team-none">This run made more than one file, and none is the main one.</p>
        <Link className="team-link" to={teamRoute(dept, { tab: 'files', run })}>
          See all files
        </Link>
      </div>
    )
  }
  return <p className="team-none">{live ? WORDS.soon : WORDS.noFiles}</p>
}
