import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { fetchFileList } from '../../api/teamResult'
import type { FileList } from '../../api/teamResult'
import { teamRoute } from '../../lib/routes'
import { FileView } from './FileView'
import { RunResult } from './RunResult'
import { pickMain, WORDS } from './result'
import type { RunDocs } from './useRunDocs'
import '../../styles/team-result.css'

type Read = { status: 'loading' } | { status: 'ready'; files: FileList | null }

/** The Result tab: the main result of the run. The rule (ported from the frozen result_view.js, never a guess from a file name): a real-run
 *  record, else the output type's own file (or the only file), else the Files list. A run that is still going says so; no state is a blank panel.
 *  `docs` is the run's groups, read once by the tab strip (`useRunDocs`) for every tab that needs them. */
export function ResultTab({ dept, run, live, docs }: { dept: string; run: string | undefined; live: boolean; docs: RunDocs }): ReactElement {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  const groups = docs.status === 'ready' ? docs.groups : null
  const known = docs.status === 'ready'
  const hasRuns = !!groups && groups.runs.length > 0

  // read again when the run stops being live: its result is there by then
  useEffect(() => {
    if (!known) return
    let alive = true
    ;(async () => {
      // the files are read only when no real run has a record: the record is the main result
      const files = hasRuns ? null : await fetchFileList(dept, run).catch(() => null)
      if (alive) setRead({ status: 'ready', files })
    })()
    return () => {
      alive = false
    }
  }, [dept, run, live, known, hasRuns, groups])

  if (!known || read.status === 'loading') {
    return (
      <p className="team-none" role="status">
        {WORDS.opening}
      </p>
    )
  }
  const { files } = read
  if (groups && groups.runs.length) return <RunResult dept={dept} run={run} runs={groups.runs} />
  if (!files) {
    return (
      <p className="team-none" role="alert">
        The result could not be read. Try again in a moment.
      </p>
    )
  }
  const main = pickMain(files, groups?.main ?? '')
  if (main.kind === 'file') {
    const doc = groups?.docs.find((d) => d.id === main.row.type) ?? null
    return <FileView dept={dept} run={run} file={main.row.file} row={main.row} doc={doc} deliverable />
  }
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
