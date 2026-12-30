import { useMemo } from 'react'
import type { ReactElement } from 'react'
import { findResults, kindsOf } from '../../api/results'
import type { Result } from '../../api/results'
import { Button, LinkButton } from '../../components/ui/Button'
import { Row, Table } from '../../components/ui/lists'
import { Pager } from '../../components/ui/Pager'
import { Failed, Nothing, Waiting } from '../../components/ui/States'
import { Select } from '../../components/ui/controls'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { runNames } from '../../lib/runNames'
import { day } from '../../lib/when'
import { LibraryPage, useShelves } from './LibraryPage'
import { ResultPanel } from './ResultPanel'
import type { LibraryEntry } from './libraryParams'
import { Find, Line, Passed, useLibraryAddress } from './pieces'
import { several } from './words'
import { SHELF_PAGE } from './useLibraryPager'

const COLS = [
  { name: 'Result', width: 'minmax(0, 1fr)' },
  { name: 'Project', width: 'minmax(90px, 180px)' },
  { name: 'Kind', width: 'minmax(80px, 160px)' },
  { name: 'Files', width: '80px' },
  { name: 'Checks passed', width: '160px' },
  { name: 'Finished', width: '112px', right: true },
]
const BESIDE = [COLS[0], COLS[1], COLS[5]]
const NONE: Result[] = []

/** The shelf of results: what every project made, the newest first. One opens beside the list. */
export function ResultsShelf({ entry }: { entry: LibraryEntry | null }): ReactElement {
  const { address, to, open } = useLibraryAddress()
  const { read, again } = useShelves().results
  const all = read.status === 'ready' ? read.data : NONE
  const { team = '', kind = '', q = '' } = address
  const found = useMemo(() => findResults(all, { team, kind, q }), [all, team, kind, q])
  const list = usePagedList({ total: read.status === 'ready' ? found.length : null, defaultSize: SHELF_PAGE, mode: 'url' })
  const teams = useMemo(() => [...new Map(all.map((r) => [r.team, r.teamName]))].sort((a, b) => a[1].localeCompare(b[1])), [all])
  const kinds = useMemo(() => [...new Set(all.flatMap(kindsOf))].sort(), [all])
  const names = useMemo(() => runNames(all.map((r) => ({ id: `${r.team}.${r.run}`, title: r.title, at: r.endedAt }))), [all])
  const chosen = entry && all.find((r) => r.run === entry.name)
  const first = all.length > 0 ? all[all.length - 1].endedAt : null
  const since = first ? day(first) : ''
  return (
    <LibraryPage
      tab="artifacts"
      h1={all.every((r) => r.finished) ? 'Everything the teams finished.' : 'Everything the teams made.'}
      sub={`${all.length > 0 ? `${several(all.length, 'result')} from ${several(teams.length, 'project')}${since ? ` since ${since}` : ''}. ` : ''}Each one keeps the files, the checks and the way it was made.`}
      onClose={() => open({ entry: undefined })}
      right={entry && read.status === 'ready' && <ResultPanel key={entry.name} result={chosen ?? null} onClose={() => open({ entry: undefined })} />}
      tools={
        all.length > 0 && (
          <>
            <Select small width={170} label="Project" value={team} onChange={(v) => to({ team: v, entry: undefined })} options={[{ value: '', label: 'Every project' }, ...teams.map(([value, label]) => ({ value, label })), ...(team && !teams.some(([id]) => id === team) ? [{ value: team, label: team }] : [])]} />
            <Select small width={130} label="Kind" value={kind} onChange={(v) => to({ kind: v, entry: undefined })} options={[{ value: '', label: 'Every kind' }, ...kinds.map((k) => ({ value: k, label: k }))]} />
            <span className="k-gr" />
            <Find label="Find a result" value={q} width={entry ? 180 : 260} onCommit={(text) => to({ q: text, entry: undefined }, true)} />
          </>
        )
      }
    >
      {read.status === 'loading' && <Waiting rows={8} label="Loading the results" />}
      {read.status === 'failed' && <Failed title="The results could not be read" text="Sutra Pro did not answer. Nothing is lost." onRetry={again} />}
      {read.status === 'ready' &&
        (found.length > 0 ? (
          <div className={`lb-rows${entry ? '' : ' lb-results-list'}`}>
            <Table label="Results" cols={entry ? BESIDE : COLS}>
              {pageSlice(found, list).map((r) => {
                const on = r === chosen
                const kinds = kindsOf(r)
                return (
                  <Row
                    key={`${r.team}.${r.run}`}
                    on={on}
                    onOpen={() => open({ entry: on ? undefined : r.run })}
                    cells={[
                      <span key="t" className="k-row lb-result" title={r.finished ? undefined : 'The run stopped before its end. This is what it left.'}>
                        <Line>{r.title}</Line>
                        {!r.finished && <span className="k-t13 k-m">stopped</span>}
                      </span>,
                      <Line key="p" soft>
                        {r.teamName}
                      </Line>,
                      ...(entry
                        ? []
                        : [
                            <span key="k" className="k-m k-ell lb-line" title={kinds.join(', ')}>
                              {kinds[0]}
                              {kinds.length > 1 && ` +${kinds.length - 1}`}
                            </span>,
                            <span key="f" className="k-m">
                              {several(r.fileCount, 'file')}
                            </span>,
                            <Passed key="c" passed={r.asked?.passed ?? 0} of={r.asked?.of ?? 0} none={r.unchecked > 0 ? 'not checked' : 'not recorded'} />,
                          ]),
                      <span key="d" className="k-m">
                        {names.get(`${r.team}.${r.run}`)!.when}
                      </span>,
                    ]}
                  />
                )
              })}
            </Table>
          </div>
        ) : all.length > 0 ? (
          <Nothing title={q ? `No result matches “${q}”` : 'No result of this kind'} text={q ? 'Try a shorter word, or look in every project.' : undefined}>
            <Button onClick={() => to({ q: undefined, team: undefined, kind: undefined })}>Show all</Button>
          </Nothing>
        ) : (
          <Nothing title="Nothing is finished yet" text="What a team makes stands here as soon as its run ends, with its files and its checks.">
            <LinkButton to="/" icon="plus">
              Start something
            </LinkButton>
          </Nothing>
        ))}
      <div className="lb-pager">
        <Pager list={list} label="Results" />
      </div>
    </LibraryPage>
  )
}
