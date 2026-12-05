import type { ReactElement } from 'react'
import type { Diff } from './sessionModel'

/** The most lines drawn; a bigger change says how many it left out (a 5,000-line Write must not be 5,000 rows). */
export const MAX_DIFF_LINES = 400

/** The change an Edit, MultiEdit or Write call makes, built from its input: removed lines, then added ones, each with its line number
 *  inside its own text. Every row is the one session grid (number | sign + code); code never wraps, it scrolls. */
export function DiffView({ diff }: { diff: Diff }): ReactElement {
  const shown = diff.lines.slice(0, MAX_DIFF_LINES)
  const hidden = diff.lines.length - shown.length
  const name = diff.file === '' ? 'the file' : diff.file
  return (
    <div className="as-diff" role="group" aria-label={`Changes to ${name}: ${diff.added} added, ${diff.removed} removed`}>
      <div className="as-diff-head">
        <span className="as-diff-file trunc" title={diff.file}>
          {diff.file === '' ? 'Changes' : diff.file}
        </span>
        <span className="as-diff-count as-num">
          <span className="as-add-n">+{diff.added}</span> <span className="as-del-n">&minus;{diff.removed}</span>
        </span>
      </div>
      <div className="as-diff-body">
        {shown.map((line, i) => {
          const first = i === 0 || shown[i - 1].hunk !== line.hunk
          return (
            <div key={`${line.hunk}:${line.kind}:${line.no}`} className="as-diff-group">
              {first && i > 0 && <div className="as-diff-sep">edit {line.hunk + 1}</div>}
              <div className={`as-diff-line as-${line.kind}`} data-diff={line.kind}>
                <span className="as-diff-no as-num">{line.no}</span>
                <span className="as-diff-sign">
                  <span aria-hidden="true">{line.kind === 'add' ? '+' : '−'}</span>
                  <span className="sr-only">{line.kind === 'add' ? 'Added line' : 'Removed line'}</span>
                </span>
                <code className="as-diff-text">{line.text === '' ? ' ' : line.text}</code>
              </div>
            </div>
          )
        })}
        {hidden > 0 && <div className="as-diff-more">{hidden} more lines are not shown here (see Raw).</div>}
      </div>
    </div>
  )
}
