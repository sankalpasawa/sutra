import type { ReactElement } from 'react'
import { testsHeadline } from '../../../api/teamDocs'
import type { TestRun } from '../../../api/teamDocs'
import { Viewer } from './FileOpen'
import { TestRows } from './TestRows'

/** Every test run that the record of the run holds. */
export const TestsOpen = ({ tests }: { tests: TestRun }): ReactElement => (
  <Viewer name="Tests" by={testsHeadline(tests)}>
    <TestRows tests={tests} />
  </Viewer>
)
