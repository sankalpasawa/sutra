import type { ReactElement } from 'react'
import { Disclosure } from '../../components/ui/Disclosure'
import { testsLine } from '../../api/teamDocs'
import type { Fix } from '../../api/teamDocs'
import type { DocMeta } from './docMeta'
import '../../styles/doc-bar.css'

const times = (n: number): string => (n === 1 ? 'once' : `${n} times`)

/** "Tests: 14 passed / Made by W-6, W-7 / Fixed once: sorting missed ..." (deck 00 / 01 code view). It is drawn only when the run recorded a
 *  test run for the file: no test data, no strip. The steps and the fixes come from the same receipts, never from a model's words. */
export function DocStrip({ meta, onTests }: { meta: Pick<DocMeta, 'tests' | 'steps' | 'fixes'>; onTests?: () => void }): ReactElement | null {
  const { tests, steps, fixes } = meta
  if (!tests) return null
  const one: Fix | null = fixes.length === 1 ? fixes[0] : null
  return (
    <>
      <p className="doc-strip">
        <span data-tone={tests.bad > 0 ? 'bad' : undefined}>
          <b>Tests:</b> {testsLine(tests)}
          {onTests && (
            <>
              {' · '}
              <button type="button" className="team-link" onClick={onTests}>
                See the tests
              </button>
            </>
          )}
        </span>
        {steps.length > 0 && (
          <span>
            <b>Made by</b> {steps.map((s) => s.name || s.id).join(', ')}
          </span>
        )}
        {one && (
          <span>
            <b>Fixed {times(one.failures)}:</b> {one.check}
          </span>
        )}
      </p>
      {fixes.length > 1 && (
        <Disclosure title="What was fixed" meta={`${fixes.length} checks`}>
          <ul className="doc-fixes">
            {fixes.map((f, i) => (
              <li key={i}>
                {f.check} (failed {times(f.failures)}, then passed)
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </>
  )
}
