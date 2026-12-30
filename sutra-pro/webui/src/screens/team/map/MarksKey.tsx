import type { ReactElement } from 'react'
import { Mark } from '../../../components/ui/Mark'
import type { State } from '../../../components/ui/Mark'
import { Popover } from '../../../components/ui/Popover'

export const Diamond = ({ made = true }: { made?: boolean }): ReactElement => (
  <svg className="rm-dia" data-made={made} width={12} height={12} viewBox="-6 -6 12 12" aria-hidden="true">
    <path d="M0 -4.5l4.5 4.5l-4.5 4.5l-4.5 -4.5z" />
  </svg>
)

/** The marks that a circle can wear. One where nothing moves ("wait") wears none: its word says so. */
const MARKS: ReadonlyArray<readonly [State, string]> = [
  ['live', 'a builder is at work'],
  ['done', 'built, and every check passed'],
  ['next', 'not started, or waits for its run with your real data'],
  ['ask', 'needs you'],
  ['bad', 'a check failed'],
  ['stop', 'stopped on the way'],
  ['off', 'another one took its place'],
]

/** What the marks of the picture stand for. */
export function MarksKey({ words }: { words: boolean }): ReactElement {
  return (
    <Popover
      label="What the marks mean"
      width={236}
      align="start"
      className="pad rm-marks"
      trigger={(t) => (
        <button {...t} type="button" className="rm-key" aria-label="What the marks mean">
          <i aria-hidden="true">?</i>
          {words && 'What the marks mean'}
        </button>
      )}
    >
      {() => (
        <ul>
          {MARKS.map(([state, says]) => (
            <li key={state}>
              <Mark state={state} />
              {says}
            </li>
          ))}
          <li>
            <Diamond />a file
          </li>
          <li>
            <Diamond made={false} />a file that is being made
          </li>
        </ul>
      )}
    </Popover>
  )
}
