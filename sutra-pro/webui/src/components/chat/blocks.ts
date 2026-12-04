/** blocks.ts — the view model of a settled turn's typed blocks: the tool-call fold (chat_fold.js)
 *  and the activity timeline (chat_live_activity.js). Data in, data out — the components render it;
 *  nothing here produces markup. Migration of sutra_app/ui/static/js/chat_fold.js + chat_live_activity.js.
 */
import type { ChatBlock } from '../../api/chat'

export const TOOL_KINDS = ['read', 'edit', 'run', 'search', 'web', 'other'] as const
export type ToolKind = (typeof TOOL_KINDS)[number]

const isKind = (k: string): k is ToolKind => (TOOL_KINDS as readonly string[]).includes(k)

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

/** One block of a turn as a card/row renders it: a tool call paired with its result, or thinking/text. */
export interface ViewBlock {
  id: string
  type: 'text' | 'thinking' | 'tool_use'
  kind: ToolKind
  name: string
  title: string
  target: string
  status: 'open' | 'ok' | 'error' | 'interrupted'
  text: string
  isError: boolean
  truncated: boolean
  output: string
}

const STATUS_WORD: Record<string, string> = { open: 'Running', ok: 'Done', error: 'Failed', interrupted: 'Interrupted, may have partly run' }
const KIND_WORD: Record<ToolKind, string> = { read: 'Read', edit: 'Edit', run: 'Run', search: 'Search', web: 'Web', other: 'Tool' }

export const statusWord = (status: string): string => STATUS_WORD[status] ?? STATUS_WORD.ok
export const kindWord = (kind: string): string => KIND_WORD[isKind(kind) ? kind : 'other']

/** The stored blocks of a settled message as the view's blocks: a tool_use + its following
 *  tool_result become ONE block; consecutive text blocks are merged (chat_live_activity.js fromStored).
 *  `failed` means the turn ended badly, so a tool with no result is 'interrupted', not 'ok'. */
export function fromStoredBlocks(blocks: ChatBlock[] | undefined, opts: { failed?: boolean } = {}): ViewBlock[] {
  const list = blocks ?? []
  const out: ViewBlock[] = []
  let lastTool: ViewBlock | null = null
  const resultSeen: boolean[] = []
  list.forEach((b, i) => {
    const id = `s${i}`
    if (b.type === 'tool_result') {
      if (lastTool !== null) {
        lastTool.status = b.is_error === true ? 'error' : 'ok'
        lastTool.isError = b.is_error === true
        lastTool.output = b.text ?? ''
        lastTool.truncated = b.truncated === true
        resultSeen[out.indexOf(lastTool)] = true
        lastTool = null
        return
      }
      out.push({ id, type: 'tool_use', kind: isKind(b.kind) ? b.kind : 'other', name: b.name ?? '', title: b.name || 'Tool result', target: '', status: b.is_error === true ? 'error' : 'ok', text: '', isError: b.is_error === true, truncated: b.truncated === true, output: b.text ?? '' })
      resultSeen[out.length - 1] = true
      return
    }
    if (b.type === 'tool_use') {
      const block: ViewBlock = { id, type: 'tool_use', kind: isKind(b.kind) ? b.kind : 'other', name: b.name ?? '', title: b.text ?? '', target: '', status: 'ok', text: '', isError: false, truncated: b.truncated === true, output: '' }
      out.push(block)
      resultSeen[out.length - 1] = false
      lastTool = block
      return
    }
    if (b.type === 'thinking') {
      out.push({ id, type: 'thinking', kind: 'other', name: '', title: '', target: '', status: 'ok', text: '', isError: false, truncated: false, output: '' })
      resultSeen[out.length - 1] = true
      return
    }
    const prev = out[out.length - 1]
    if (b.type === 'text' && prev && prev.type === 'text') {
      prev.text += b.text ?? ''
      return
    }
    out.push({ id, type: 'text', kind: 'other', name: '', title: '', target: '', status: 'ok', text: b.text ?? '', isError: false, truncated: b.truncated === true, output: '' })
    resultSeen[out.length - 1] = true
  })
  out.forEach((b, i) => {
    if (b.type === 'tool_use' && resultSeen[i] !== true && opts.failed === true) b.status = 'interrupted'
  })
  return out
}

/** "12 tool calls: 8 read, 3 run, 1 failed" computed from already-paired view blocks (the live turn
 *  and settled fold both have ViewBlocks, not raw ChatBlocks). */
export function foldLineFromView(view: ViewBlock[]): string {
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
export function activitySummary(view: ViewBlock[]): string {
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
