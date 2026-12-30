/** messageModel.ts — what ONE chat message draws. A pure model: a stored message (or the turn streaming right now) in,
 *  a list of Parts out; the view maps each Part to markup and draws nothing else. A message whose list is blank is not
 *  drawn at all (no wrapper, no head): `isBlank(parts)` is the only gate, so a hollow "Sutra" bubble cannot exist.
 *
 *  Parts: `text`, `thinking`, `tools`, `card`, `files`, `notice`. The shapes a stored message takes, and what each draws,
 *  are pinned by __tests__/message-model.test.ts.
 *
 *  This file also owns the one block view type (`BlockView`, a tool call paired with its result, thinking, or text) that
 *  the settled message and the live turn both use, and the pairing of stored blocks (moved from blocks.ts).
 */
import type { ChatBlock } from '../../api/chat'
import type { ChatCard } from '../../api/chatCards'
import { toolKind } from './blocks'
import type { ToolKind } from './blocks'

/** One block of a turn as a card/row renders it: a tool call paired with its result, or thinking/text. */
export interface BlockView {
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

export type Part =
  | { t: 'text'; text: string; streaming?: boolean }
  | { t: 'thinking'; open?: boolean }
  | { t: 'tools'; blocks: BlockView[]; live?: boolean }
  | { t: 'card'; card: ChatCard }
  | { t: 'files'; names: string[] }
  | { t: 'notice'; text: string; tone?: 'bad'; retry?: boolean; over?: boolean }

/** The fields of a message the model reads (a FullMessage of useLiveChat satisfies it). */
export interface MessageLike {
  role: 'user' | 'agent' | 'system'
  kind: 'text' | 'question' | 'card' | 'note' | 'error'
  text: string
  state?: 'ok' | 'pending' | 'error'
  blocks?: ChatBlock[]
  ordered?: boolean
  card?: ChatCard | null
  attachments?: Array<Record<string, unknown>>
  send?: 'pending' | 'sent' | 'failed'
  error?: string
  over?: boolean
}

export const ERROR_TEXT = 'The model could not answer.'
export const NO_ANSWER_TEXT = 'No answer was stored.'

/** The server writes this row when a run broke off by a fault, always in these words (projector.py `CRASH_TEXT`). There is nothing here to try again: the
 *  run goes on, or is started over, on its own page. */
export const isBrokeOff = (m: Pick<MessageLike, 'role' | 'kind' | 'text'>): boolean => m.role === 'system' && m.kind === 'error' && m.text === 'Something went wrong. Try again.'

const filled = (s: string | undefined): s is string => typeof s === 'string' && s.trim() !== ''

/** The stored blocks of a settled message as the view's blocks: a tool_use + its following
 *  tool_result become ONE block; consecutive text blocks are merged (chat_live_activity.js fromStored).
 *  `failed` means the turn ended badly, so a tool with no result is 'interrupted', not 'ok'. */
export function fromStoredBlocks(blocks: ChatBlock[] | undefined, opts: { failed?: boolean } = {}): BlockView[] {
  const list = blocks ?? []
  const out: BlockView[] = []
  let lastTool: BlockView | null = null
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
      out.push({ id, type: 'tool_use', kind: toolKind(b.kind), name: b.name ?? '', title: b.name || 'Tool result', target: '', status: b.is_error === true ? 'error' : 'ok', text: '', isError: b.is_error === true, truncated: b.truncated === true, output: b.text ?? '' })
      resultSeen[out.length - 1] = true
      return
    }
    if (b.type === 'tool_use') {
      const block: BlockView = { id, type: 'tool_use', kind: toolKind(b.kind), name: b.name ?? '', title: b.text ?? '', target: '', status: 'ok', text: '', isError: false, truncated: b.truncated === true, output: '' }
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

/** Blocks in the order they ran -> parts: a run of tool calls is ONE `tools` part, text keeps its place, a run of
 *  thinking is one row. Blank text draws nothing. */
function inOrder(blocks: BlockView[], live: boolean): Part[] {
  const parts: Part[] = []
  for (const b of blocks) {
    const last = parts[parts.length - 1]
    if (b.type === 'tool_use') {
      if (last && last.t === 'tools') last.blocks.push(b)
      else parts.push(live ? { t: 'tools', blocks: [b], live: true } : { t: 'tools', blocks: [b] })
    } else if (b.type === 'thinking') {
      const open = live && b.status === 'open'
      if (last && last.t === 'thinking') last.open = last.open === true || open
      else parts.push(open ? { t: 'thinking', open: true } : { t: 'thinking' })
    } else if (filled(b.text)) {
      parts.push(live ? { t: 'text', text: b.text, streaming: true } : { t: 'text', text: b.text })
    }
  }
  return parts
}

const fileNames = (m: MessageLike): string[] => (m.attachments ?? []).map((a) => String(a?.name ?? 'file'))

/** What a stored message draws. An empty list means: draw nothing. */
export function messageParts(m: MessageLike): Part[] {
  const parts: Part[] = []
  const text = typeof m.text === 'string' ? m.text : ''
  const sendState = (): void => {
    if (m.send === 'pending') parts.push({ t: 'notice', text: 'Sending…' })
    if (m.send === 'failed') parts.push({ t: 'notice', text: m.error ?? 'Not sent.', tone: 'bad', retry: true, ...(m.over ? { over: true } : {}) })
  }

  if (m.role === 'user') {
    if (filled(text)) parts.push({ t: 'text', text })
    const names = fileNames(m)
    if (names.length > 0) parts.push({ t: 'files', names })
    sendState()
    return parts
  }

  const blocks = fromStoredBlocks(m.blocks, { failed: m.kind === 'error' })
  if (m.ordered === true && blocks.length > 0) {
    // the whole turn is stored in the order it ran, text included (D212): draw it that way.
    const run = inOrder(blocks, false)
    if (!run.some((p) => p.t === 'text') && filled(text)) run.push({ t: 'text', text })
    parts.push(...run)
  } else {
    // an older message: its tool calls first, then what it said (m.text is the reply).
    const tools = blocks.filter((b) => b.type === 'tool_use')
    if (tools.length > 0) parts.push({ t: 'tools', blocks: tools })
    if (blocks.some((b) => b.type === 'thinking')) parts.push({ t: 'thinking' })
    if (filled(text)) parts.push({ t: 'text', text })
  }
  if (m.card) parts.push({ t: 'card', card: m.card })
  if (m.kind === 'error' && !parts.some((p) => p.t === 'text')) parts.push({ t: 'text', text: ERROR_TEXT })
  const names = fileNames(m)
  if (names.length > 0) parts.push({ t: 'files', names })
  if (parts.length === 0 && m.state === 'error') parts.push({ t: 'notice', text: NO_ANSWER_TEXT, tone: 'bad' })
  sendState()
  return parts
}

/** What the turn streaming right now draws (its blocks, in order). Empty while the model has said or done nothing yet. */
export function liveParts(blocks: BlockView[]): Part[] {
  return inOrder(blocks, true)
}

const partIsEmpty = (p: Part): boolean => {
  switch (p.t) {
    case 'text':
      return !filled(p.text)
    case 'tools':
      return p.blocks.length === 0
    case 'files':
      return p.names.length === 0
    case 'notice':
      return !filled(p.text)
    default:
      return false
  }
}

/** True when there is nothing to draw: the message is not drawn at all. */
export function isBlank(parts: readonly Part[]): boolean {
  return parts.every(partIsEmpty)
}
