import type { ReactElement } from 'react'
import type { Diff } from './sessionModel'

/** The most lines drawn; a bigger change says how many it left out (a 5,000-line Write must not be 5,000 rows). */
export const MAX_DIFF_LINES = 400

/** What was written, line by line with its numbers. In a change the lines that went and the lines that came are marked; a new file is only its lines. */
export function DiffView({ diff }: { diff: Diff }): ReactElement {
  const shown = diff.lines.slice(0, MAX_DIFF_LINES)
  const hidden = diff.lines.length - shown.length
  const change = diff.removed > 0
  return (
    <>
      <div className="as-code as-numbered" role="group" aria-label={`${diff.file || 'The file'}: ${diff.added} lines written, ${diff.removed} taken out`}>
        {shown.map((line, i) => (
          <div key={i} className={[change ? line.kind : '', i > 0 && shown[i - 1].hunk !== line.hunk ? 'gap' : ''].filter(Boolean).join(' ') || undefined} data-n={line.no}>
            {change && line.kind !== 'same' && <span className="sr-only">{line.kind === 'add' ? 'New: ' : 'Taken out: '}</span>}
            {line.text}
          </div>
        ))}
      </div>
      {hidden > 0 && <p className="as-note">{hidden.toLocaleString('en-US')} more lines are not shown here.</p>}
    </>
  )
}
