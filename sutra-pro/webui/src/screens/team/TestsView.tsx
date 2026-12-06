import type { ReactElement } from 'react'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { testsHeadline } from '../../api/teamDocs'
import type { TestCheck, TestRun } from '../../api/teamDocs'
import { DocBar } from '../../components/ui/DocBar'
import '../../styles/doc-bar.css'

const MARK = { pass: '✓', fail: '✗', none: '–' } as const

function resultOf(c: TestCheck): keyof typeof MARK {
  return c.pass === true ? 'pass' : c.pass === false ? 'fail' : 'none'
}

/** Where the engine ran the tests, from the receipts' own words ("on a copy, without a sandbox" / "in the sandbox"). Code ran them, never the
 *  builder: every run is of a copy of the folder. */
export function whereLine(t: TestRun): string {
  const sandbox = t.checks.every((c) => c.where === 'sandbox')
  return `Run by code on a copy of the folder${sandbox ? ', in the sandbox' : ''}, not by the one that built it.`
}

/** The Tests view (deck 00 / 01): one row for every test run the run recorded, with its result and what it printed last. */
export function TestsView({ tests, onBack }: { tests: TestRun; onBack: () => void }): ReactElement {
  const pager = usePagedList({ total: tests.checks.length, defaultSize: 12 })
  return (
    <div className="tr-tests">
      <DocBar
        badge="TEST"
        name="Tests"
        before={
          <button type="button" className="team-link tr-back" onClick={onBack}>
            All files
          </button>
        }
        meta={`${testsHeadline(tests)}. ${whereLine(tests)}`}
      />
      <ul className="tr-files" aria-label="The tests that ran">
        {pageSlice(tests.checks, pager).map((c) => (
          <li key={`${c.atom}|${c.target}`} className="tr-testrow" data-result={resultOf(c)}>
            <span className="tr-testmark" aria-hidden="true">
              {MARK[resultOf(c)]}
            </span>
            <span className="tr-testbody">
              <b>{c.check || c.target}</b>
              <small className="team-mono">{c.target}</small>
              <small>
                {resultOf(c) === 'pass' ? 'Passed' : resultOf(c) === 'fail' ? 'Failed' : 'Could not run'}
                {c.evidence ? `: ${c.evidence}` : ''}
              </small>
            </span>
          </li>
        ))}
      </ul>
      <Pagination list={pager} label="Tests" />
    </div>
  )
}
