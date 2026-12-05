/** blocks.ts — the bridge between the chat's block view (`BlockView`, messageModel.ts: a tool call paired with its
 *  result, as stored or as streamed) and the shared session cards (components/session: `ToolCard`, `ThinkingRow`).
 *  The chat column draws a tool call with the SAME card the Session view draws; this file only reshapes what the chat
 *  has. It never invents: a stored or streamed call carries no input, no diff and no duration, so those stay absent and
 *  the card hides what it does not have.
 */
import type { ToolBlock, ToolOutput, ToolStatus } from '../session/sessionModel'
import type { BlockView } from './messageModel'

const TOOL_KINDS = ['read', 'edit', 'run', 'search', 'web', 'other'] as const
export type ToolKind = (typeof TOOL_KINDS)[number]

/** Any kind string as one of the six kinds ('other' for what is not one). */
export const toolKind = (k: unknown): ToolKind => (typeof k === 'string' && (TOOL_KINDS as readonly string[]).includes(k) ? (k as ToolKind) : 'other')

const KIND_NAME: Record<ToolKind, string> = { read: 'Read', edit: 'Edit', run: 'Run', search: 'Search', web: 'Web', other: 'Tool' }

/** A chat block's status as the card's: `open` is running, `error` (or a failed result) is failed. */
function toolStatus(b: BlockView): ToolStatus {
  if (b.isError || b.status === 'error') return 'failed'
  if (b.status === 'open') return 'running'
  if (b.status === 'interrupted') return 'interrupted'
  return 'done'
}

/** One chat tool block as a session `ToolBlock`. The one-line argument is what the block says it did (`title`, plus the
 *  streamed `target` when it adds something); the output is the stored result text, `null` while there is none. */
export function toToolBlock(b: BlockView): ToolBlock {
  const name = b.name || b.title || KIND_NAME[b.kind]
  const summary = [b.title !== name ? b.title : '', b.target].filter((s) => s !== '').join(' ')
  const output: ToolOutput | null = b.output !== '' ? { text: b.output, stderr: '', isError: b.isError || b.status === 'error' } : null
  return {
    kind: 'tool',
    id: b.id,
    toolUseId: b.id,
    name,
    toolKind: b.kind,
    summary,
    input: undefined,
    status: toolStatus(b),
    output,
    note: null,
    diff: null,
    durationMs: null,
    cut: b.truncated,
  }
}
