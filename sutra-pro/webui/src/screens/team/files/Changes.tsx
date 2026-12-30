import type { ReactElement } from 'react'
import { Nothing, Waiting, Failed } from '../../../components/ui/States'
import type { Read } from '../../../hooks/useRead'
import { several } from '../../../lib/words'
import { around, diffLines } from './diff'

export interface Pair {
  before: string
  after: string
}

const SIGN = { same: ' ', add: '+', del: '-' } as const

/** What changed in a file, line by line, with a few lines around each change. `against` says what it is compared with. */
export function Changes({ read, again, against }: { read: Read<Pair>; again: () => void; against: string }): ReactElement {
  if (read.status === 'loading') return <Waiting rows={6} label="Comparing" />
  if (read.status === 'failed') return <Failed title="The two versions could not be read" error={read.error} onRetry={again} />
  const lines = diffLines(read.data.before, read.data.after)
  if (lines === null) return <Nothing title="Too much changed to show it line by line" text="Read the file as it is now." />
  const added = lines.filter((l) => l.how === 'add').length, gone = lines.filter((l) => l.how === 'del').length
  if (added + gone === 0) return <Nothing title="Nothing changed" text={`It is the same as ${against}.`} />
  return (
    <>
      <p className="k-t13 k-m rf-said">{`${several(added, 'line')} added and ${gone} taken out, against ${against}.`}</p>
      <div className="k-cb rf-diff" tabIndex={0} role="group" aria-label="What changed">
        {around(lines).map((l, i) =>
          l === null ? (
            <div key={i} className="rf-gap" aria-hidden="true">
              …
            </div>
          ) : (
            <div key={i} className={l.how === 'same' ? undefined : l.how}>
              <span className="rf-no" aria-hidden="true">
                {l.no ?? ''}
              </span>
              <span>{SIGN[l.how]} </span>
              {l.text}
            </div>
          ),
        )}
      </div>
    </>
  )
}
