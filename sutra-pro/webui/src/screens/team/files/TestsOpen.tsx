import type { ReactElement } from 'react'
import { testsHeadline } from '../../../api/teamDocs'
import type { TestCheck, TestRun } from '../../../api/teamDocs'
import { Mark } from '../../../components/ui/Mark'
import { Pagination } from '../../../components/ui/Pagination'
import { ListRow } from '../../../components/ui/lists'
import { pageSlice, usePagedList } from '../../../hooks/usePagedList'
import { useRun } from '../RunContext'
import { Viewer } from './FileOpen'

const WORD = (c: TestCheck): string => (c.pass === true ? 'Passed' : c.pass === false ? 'Failed' : 'Could not run')

/** Where the tests ran, in the words of their own records: always on a copy of the folder, and never by the builder. */
export const ranOn = (t: TestRun): string => `Run by code on a copy of the folder${t.checks.every((c) => c.where === 'sandbox') ? ', in the sandbox' : ''}, not by the one that built it.`

/** Every test run that the record holds: what it proved, on which file, and what it printed last. */
export function TestsOpen({ tests }: { tests: TestRun }): ReactElement {
  const { nest, go } = useRun()
  const pager = usePagedList({ total: tests.checks.length, defaultSize: 12 })
  return (
    <Viewer name="Tests" by={testsHeadline(tests)}>
      <p className="k-t13 k-m rf-said">{ranOn(tests)}</p>
      <div role="list" aria-label="The tests that ran">
        {pageSlice(tests.checks, pager).map((c) => (
          <div role="listitem" key={`${c.atom}|${c.target}`}>
            <ListRow
              sign={<Mark state={c.pass === true ? 'done' : c.pass === false ? 'bad' : 'off'} size={16} />}
              head={c.check || c.target}
              sub={[WORD(c), c.target, c.evidence].filter(Boolean).join(', ')}
              end={nest?.byId.get(c.workflow)?.tag}
              onOpen={nest?.byId.has(c.workflow) ? () => go({ side: 'workflow', of: c.workflow }) : undefined}
            />
          </div>
        ))}
      </div>
      <Pagination list={pager} label="Tests" />
    </Viewer>
  )
}
