import type { ReactElement } from 'react'
import { OpenLine } from './OpenLine'
import type { ThinkingBlock } from './sessionModel'

/** "Thought for 4 s": it opens to the thinking when the record kept it. */
export const ThinkingRow = ({ block }: { block: ThinkingBlock }): ReactElement => (
  <OpenLine icon="more" head={block.label} sub={block.expandable ? undefined : 'what it thought was not kept'} state="thinking">
    {block.expandable ? () => <p className="as-thought k-f2">{block.text}</p> : undefined}
  </OpenLine>
)
