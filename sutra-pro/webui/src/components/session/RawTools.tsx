import type { ReactElement } from 'react'
import { Button, IconButton } from '../ui/Button'
import { FindBox } from '../ui/controls'

/** What the raw lines can be searched by: a word in the lines that are loaded, and in the whole session. */
export function RawTools({ needle, onNeedle, looking, matches, onStep, whole, onWhole, wrap, onWrap }: { needle: string; onNeedle: (text: string) => void; /** The lines are being read. */ looking: boolean; matches: number; onStep: (by: 1 | -1) => void; whole: string; onWhole: (q: string) => void; wrap: boolean; onWrap: () => void }): ReactElement {
  return (
    <div className="as-tools as-rawtools" role="toolbar" aria-label="Raw lines">
      <FindBox label="Find in the loaded lines" value={needle} onChange={onNeedle} width={220} />
      {needle.trim() !== '' && (
        <span className="k-t13 k-m" role="status">
          {looking ? 'Looking for it' : matches === 0 ? 'Not in the loaded lines' : matches === 1 ? 'Once in the loaded lines' : `${matches.toLocaleString('en-US')} times in the loaded lines`}
        </span>
      )}
      <IconButton small icon="up" label="The place before" disabled={matches === 0} onClick={() => onStep(-1)} />
      <IconButton small icon="down" label="The next place" disabled={matches === 0} onClick={() => onStep(1)} />
      <Button small look="ghost" disabled={needle.trim() === ''} onClick={() => onWhole(needle)}>
        Find in the whole session
      </Button>
      {whole !== '' && (
        <Button small look="ghost" onClick={() => onWhole('')}>
          Show all lines
        </Button>
      )}
      <span className="k-gr" />
      <Button small look="ghost" on={wrap} aria-pressed={wrap} onClick={onWrap}>
        Wrap
      </Button>
    </div>
  )
}
