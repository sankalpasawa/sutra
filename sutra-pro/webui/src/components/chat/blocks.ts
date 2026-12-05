/** blocks.ts — the view model of a settled turn's typed blocks: the tool-call fold (chat_fold.js)
 *  and the activity timeline (chat_live_activity.js). Data in, data out — the components render it;
 *  nothing here produces markup. Migration of sutra_app/ui/static/js/chat_fold.js + chat_live_activity.js.
 *  The block view type and the pairing of stored blocks live in messageModel.ts.
 */
import type { ChatBlock } from '../../api/chat'
import type { BlockView } from './messageModel'

export const TOOL_KINDS = ['read', 'edit', 'run', 'search', 'web', 'other'] as const
export type ToolKind = (typeof TOOL_KINDS)[number]

const isKind = (k: string): k is ToolKind => (TOOL_KINDS as readonly string[]).includes(k)

/** Any kind string as one of the six kinds ('other' for what is not one). */
export const toolKind = (k: unknown): ToolKind => (typeof k === 'string' && isKind(k) ? k : 'other')

export interface ToolSummary {
  calls: number
  kinds: Record<ToolKind, number>
  failed: number
}

/** Count the tool calls of a turn by kind, plus how many results failed (chat_fold.js summarize). */
export function summarizeTools(blocks: ChatBlock[] | undefined): ToolSummary {
  const kinds = { read: 0, edit: 0, run: 0, search: 0, web: 0, other: 0 } as Record<ToolKind, number>
  let calls = 0
  let failed = 0
  for (const b of blocks ?? []) {
    if (b.type === 'tool_use') {
      calls += 1
      kinds[isKind(b.kind) ? b.kind : 'other'] += 1
    } else if (b.type === 'tool_result' && b.is_error === true) {
      failed += 1
    }
  }
  return { calls, kinds, failed }
}

/** "12 tool calls: 8 read, 3 run, 1 failed" ("" when the turn made no tool call) (chat_fold.js line). */
export function foldLine(blocks: ChatBlock[] | undefined): string {
  const s = summarizeTools(blocks)
  if (s.calls === 0) return ''
  const parts = TOOL_KINDS.filter((k) => s.kinds[k] > 0).map((k) => `${s.kinds[k]} ${k}`)
  if (s.failed > 0) parts.push(`${s.failed} failed`)
  return `${s.calls} tool call${s.calls === 1 ? '' : 's'}: ${parts.join(', ')}`
}

const STATUS_WORD: Record<string, string> = { open: 'Running', ok: 'Done', error: 'Failed', interrupted: 'Interrupted, may have partly run' }
const KIND_WORD: Record<ToolKind, string> = { read: 'Read', edit: 'Edit', run: 'Run', search: 'Search', web: 'Web', other: 'Tool' }

export const statusWord = (status: string): string => STATUS_WORD[status] ?? STATUS_WORD.ok
export const kindWord = (kind: string): string => KIND_WORD[isKind(kind) ? kind : 'other']

/** "12 tool calls: 8 read, 3 run, 1 failed" computed from already-paired view blocks (the live turn
 *  and settled fold both have ViewBlocks, not raw ChatBlocks). */
export function foldLineFromView(view: BlockView[]): string {
  const kinds = { read: 0, edit: 0, run: 0, search: 0, web: 0, other: 0 } as Record<ToolKind, number>
  let calls = 0
  let failed = 0
  for (const b of view) {
    if (b.type !== 'tool_use') continue
    calls += 1
    kinds[isKind(b.kind) ? b.kind : 'other'] += 1
    if (b.status === 'error' || b.isError) failed += 1
  }
  if (calls === 0) return ''
  const parts = TOOL_KINDS.filter((k) => kinds[k] > 0).map((k) => `${kinds[k]} ${k}`)
  if (failed > 0) parts.push(`${failed} failed`)
  return `${calls} tool call${calls === 1 ? '' : 's'}: ${parts.join(', ')}`
}

/** The one-line activity summary of a turn: "3 tool calls, 1 failed" ("" when none). */
export function activitySummary(view: BlockView[]): string {
  let tools = 0
  let failed = 0
  let interrupted = 0
  for (const b of view) {
    if (b.type !== 'tool_use') continue
    tools += 1
    if (b.status === 'error' || b.isError) failed += 1
    else if (b.status === 'interrupted') interrupted += 1
  }
  if (tools === 0) return ''
  const parts = [`${tools} tool call${tools === 1 ? '' : 's'}`]
  if (failed > 0) parts.push(`${failed} failed`)
  if (interrupted > 0) parts.push(`${interrupted} interrupted`)
  return parts.join(', ')
}
