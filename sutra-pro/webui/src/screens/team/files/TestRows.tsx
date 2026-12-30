import type { ReactElement } from 'react'
import type { Fix, TestCheck, TestRun } from '../../../api/teamDocs'
import { Mark } from '../../../components/ui/Mark'
import { Pager } from '../../../components/ui/Pager'
import { ListRow } from '../../../components/ui/lists'
import { pageSlice, usePagedList } from '../../../hooks/usePagedList'
import { useRun } from '../RunContext'
import { several } from '../../../lib/words'

const WORD = (c: TestCheck): string => (c.pass === true ? 'Passed' : c.pass === false ? 'Failed' : 'Could not run')

/** Where the tests ran, in the words of their own records: always on a copy of the folder, and never by the builder. */
const ranOn = (t: TestRun): string => `Run by code on a copy of the folder${t.checks.every((c) => c.where === 'sandbox') ? ', in the closed room' : ''}, not by the one that built it.`

/** Test runs of the record: what each proved, on which file, and what it printed last. Each leads to its workflow. */
export function TestRows({ tests }: { tests: TestRun }): ReactElement {
  const { nest, go } = useRun()
  const pager = usePagedList({ total: tests.checks.length, defaultSize: 12 })
  return (
    <>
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
      <Pager list={pager} label="Tests" />
    </>
  )
}

/** What a check sent back, and the team then put right. */
export function FixRows({ fixes }: { fixes: readonly Fix[] }): ReactElement {
  const { nest, go } = useRun()
  return (
    <div role="list" aria-label="What was fixed">
      {fixes.map((f, i) => (
        <div role="listitem" key={i}>
          <ListRow
            sign={<Mark state="done" size={16} />}
            head={f.check}
            sub={`Failed ${several(f.failures, 'time')}, then passed`}
            end={nest?.byId.get(f.workflow)?.tag}
            onOpen={nest?.byId.has(f.workflow) ? () => go({ side: 'workflow', of: f.workflow }) : undefined}
          />
        </div>
      ))}
    </div>
  )
}
