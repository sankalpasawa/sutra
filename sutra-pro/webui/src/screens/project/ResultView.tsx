import { useMemo } from 'react'
import type { ReactElement } from 'react'
import { Pill } from '../../components/ui/Pill'
import type { PillTone } from '../../components/ui/Pill'
import type { NodeMessage, ProjectSnapshot } from '../../api/project'
import { projectQuiet, quietStatusWord } from './quiet'
import { useQuiet } from './useProjectQuiet'
import { changedFiles, clean, sentence, STATUS_WORDS, stopWords, textOf, verdictPrefix, word } from './projectText'
import { TextBody } from '../../components/ui/FileBody'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'

/** The files of "Files it changed in your folder" on one page. */
export const CHANGED_PER_PAGE = 12

const TONE: Record<string, PillTone> = {
  planning: 'building',
  awaiting_approval: 'waiting',
  running: 'building',
  reviewing: 'building',
  done: 'done',
  done_with_open_items: 'done',
  stopped: 'waiting',
  failed: 'waiting',
}

/** The run's result the way the old team page showed it (result_view.js / run_result.js): the
 *  status, a short summary of the latest hand-off, and the files the team changed in your folder.
 *  Built only from the project's own data — no team-run endpoint, so nothing is invented. */
export function ResultView({
  snapshot,
  messages,
}: {
  snapshot: ProjectSnapshot
  messages: NodeMessage[]
}): ReactElement {
  const p = snapshot.project
  const quiet = useQuiet()
  const status = p.paused ? 'Paused' : quietStatusWord(word(STATUS_WORDS, p.status, 'Working'), snapshot, quiet)
  const tone: PillTone = p.paused || projectQuiet(snapshot, quiet) !== null ? 'waiting' : (TONE[p.status] ?? 'building')
  const why = clean(p.stop_reason)
  const showWhy = why && ['stopped', 'failed', 'done_with_open_items', 'done'].includes(p.status)

  // the latest hand-off that said something in plain words
  let summary = ''
  for (const m of messages ?? []) {
    const said = (verdictPrefix(m.body) + textOf(m.body)).trim()
    if (said) summary = said
  }
  const files = useMemo(() => changedFiles(messages ?? []), [messages])
  const pager = usePagedList({ total: files.length, defaultSize: CHANGED_PER_PAGE, mode: 'state' })
  const request = (snapshot.request ?? '').trim()
  const done = ['done', 'done_with_open_items', 'stopped', 'failed'].includes(p.status)

  return (
    <div className="pw-result">
      <section className="pw-result-card">
        <div className="pw-result-head">
          <h2>Result</h2>
          <Pill tone={tone} dot>
            {status}
          </Pill>
        </div>
        {showWhy && (
          <p className="pw-why">
            <b>Why:</b> {sentence(stopWords(why, null))}
          </p>
        )}
        {summary ? (
          <p className="pw-result-summary">{summary}</p>
        ) : (
          <p className="pw-note">{done ? 'The run left no summary.' : 'Your result will appear here when the team finishes.'}</p>
        )}
      </section>

      {request && (
        <section className="pw-result-sec" aria-labelledby="pw-brief-h">
          <h3 id="pw-brief-h">Your request</h3>
          <div className="pw-brief">
            <TextBody kind="markdown" text={request} file="request.md" />
          </div>
        </section>
      )}

      <section className="pw-result-sec" aria-labelledby="pw-changed-h">
        <h3 id="pw-changed-h" tabIndex={-1} data-paged-heading>
          Files it changed in your folder
        </h3>
        {files.length > 0 ? (
          <>
            <ul className="pw-files">
              {pageSlice(files, pager).map((f) => (
                <li key={f} className="pw-file">
                  {f}
                </li>
              ))}
            </ul>
            <Pagination list={pager} label="Files" />
          </>
        ) : (
          <p className="pw-note">No files changed in your folder yet.</p>
        )}
      </section>
    </div>
  )
}
