import type { ReactElement } from 'react'
import { useDisclosure } from '../../hooks/useDisclosure'
import { Icon } from '../ui/Icon'
import type { ThinkingBlock } from './sessionModel'

export const THINKING_NOT_KEPT = "(the model's thinking was not kept)"

/** "Thought for 4 s": one collapsed row. It opens to the thinking text only when the record kept any; a record that did not says so
 *  on the row and is not a button (nothing to open). */
export function ThinkingRow({ block }: { block: ThinkingBlock }): ReactElement {
  const d = useDisclosure()
  if (!block.expandable) {
    return (
      <div className="as-row as-think as-think-empty" data-kind="thinking">
        <span className="as-badge" aria-hidden="true">
          <Icon name="more" size={14} />
        </span>
        <span className="as-main trunc">
          {block.label} <span className="as-faint">{THINKING_NOT_KEPT}</span>
        </span>
        <span className="as-end" />
      </div>
    )
  }
  return (
    <div className="as-think" data-kind="thinking" data-open={d.open ? 'true' : 'false'}>
      <button type="button" className="as-row as-head" {...d.buttonProps}>
        <span className="as-badge" aria-hidden="true">
          <Icon name="more" size={14} />
        </span>
        <span className="as-main trunc">{block.label}</span>
        <span className="as-end">
          <span className="as-chev" aria-hidden="true">
            <Icon name="down" size={14} />
          </span>
        </span>
      </button>
      {d.open && (
        <div {...d.panelProps} className="as-panel-body as-think-text">
          {block.text}
        </div>
      )}
    </div>
  )
}
