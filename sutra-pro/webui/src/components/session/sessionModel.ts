/** sessionModel.ts — transcript events in, the conversation the session view draws out. Pure: no React, no fetch.
 *
 *  Two sources feed it, both as `events[] = {off, end, kind, ts, raw, cut}` (the transcript wire shape):
 *    'claude'  one Claude Code session record per event (`kind` is the record `type`, `raw` the record);
 *    'engine'  one engine AI call per event (`kind: 'call'`, `raw` the cleaned calls.jsonl row).
 *
 *  What it decides (and the UI only draws):
 *    - assistant records that share a `message.id` are ONE message; two ids stay two messages;
 *    - a `tool_result` is paired to its `tool_use` by `tool_use_id`, wherever the two records sit; a result whose
 *      call is not in the loaded events (an earlier page) becomes an orphan card, it is never dropped;
 *    - a turn is one user prompt and everything up to the next prompt. Order is EVENT order, never `ts` order, so
 *      prepending an earlier page leaves every later turn exactly as it was;
 *    - the footer's tokens are the LAST usage of each `message.id` (the records of one message repeat it);
 *    - cost comes only from a `cost-state` record (or an engine call's own `usd`), `null` otherwise: never estimated;
 *    - nothing is hidden silently: the resume handshake is the one exception, every other record that the
 *      conversation does not draw is counted in `Turn.otherRecords` ("see Raw").
 */

import { ownName } from './deeds'
import { readCall } from './readableCall'
import type { ReadableCall } from './readableCall'

// ---------------------------------------------------------------- wire

/** One transcript event as the server sends it. */
export interface SessionEvent {
  off?: number
  end?: number
  kind: string
  ts?: string | null
  raw: unknown
  /** the server capped long strings in `raw` */
  cut?: boolean
}

export type SessionSource = 'claude' | 'engine'

// ---------------------------------------------------------------- view model

export type ToolKind = 'read' | 'edit' | 'run' | 'search' | 'web' | 'other'
/** `running`: no result yet, in a session that is live; `interrupted`: no result, in a session that is not live (it stopped or crashed before the
 *  result came, so nothing will arrive); `unloaded`: no result among the loaded events, but they stop short of the end of the session, so it may be
 *  on a page that is not loaded; `unknown`: an engine call whose `ok` was not logged (never assumed done or failed). */
export type ToolStatus = 'running' | 'done' | 'failed' | 'interrupted' | 'unloaded' | 'unknown'

/** Where the loaded events stand in the session, which is what decides a call that has no result:
 *  `live` the session is running, the result may still come; `ended` the events reach the end of a session that is not running, so none will;
 *  `cut` the events are an older window that stops short of the end, so the result may sit on a page that is not loaded. */
export type SessionTail = 'live' | 'ended' | 'cut'

export interface DiffLine {
  kind: 'add' | 'del' | 'same'
  /** 1-based line number inside the old text (del) or the new text (add, same) of its hunk */
  no: number
  text: string
  /** which edit of a MultiEdit the line belongs to (0 for Edit and Write) */
  hunk: number
}

export interface Diff {
  file: string
  added: number
  removed: number
  lines: DiffLine[]
}

export interface ToolOutput {
  text: string
  /** Bash only: the stderr stream, shown in a second block */
  stderr: string
  isError: boolean
}

export interface ToolBlock {
  kind: 'tool'
  id: string
  toolUseId: string
  name: string
  toolKind: ToolKind
  summary: string
  input: unknown
  status: ToolStatus
  output: ToolOutput | null
  /** engine calls keep no tool output: the sentence to show instead */
  note: string | null
  diff: Diff | null
  durationMs: number | null
  /** the server capped long strings in the call or its result */
  cut: boolean
}

export interface TextBlock {
  kind: 'text'
  id: string
  text: string
}

export interface ThinkingBlock {
  kind: 'thinking'
  id: string
  /** "Thought for 4 s" */
  label: string
  text: string
  durationMs: number | null
  /** only a record that kept the thinking text can open */
  expandable: boolean
}

export interface OtherBlock {
  kind: 'other'
  id: string
  blockType: string
}

export type Block = TextBlock | ThinkingBlock | ToolBlock | OtherBlock

export interface AssistantEntry {
  kind: 'assistant'
  id: string
  messageId: string
  model: string | null
  ts: string | null
  subagent: boolean
  blocks: Block[]
}

/** A tool result whose call is not among the loaded events. */
export interface OrphanEntry {
  kind: 'orphan'
  id: string
  toolUseId: string
  output: ToolOutput
  cut: boolean
  subagent: boolean
}

/** A muted one-line record ("Stop hook ran (2)"). */
export interface SystemEntry {
  kind: 'system'
  id: string
  text: string
}

/** A user text that does not open a turn: a subagent's task prompt, or text beside tool results. */
export interface UserTextEntry {
  kind: 'user_text'
  id: string
  text: string
  ts: string | null
  subagent: boolean
}

/** A record the server could not serve (`kind: 'unreadable'`: a line longer than its reader, a character no body can carry): a quiet row at
 *  its own position, so the reader sees that something is missing and where, never a silent gap and never only a count. */
export interface UnreadableEntry {
  kind: 'unreadable'
  id: string
  /** the server's own reason ('' when it gave none) */
  reason: string
}

export type Entry = AssistantEntry | OrphanEntry | SystemEntry | UserTextEntry | UnreadableEntry

export interface UserPrompt {
  text: string
  ts: string | null
}

export interface TurnFooter {
  /** first to last `ts` of the turn's records (engine: the call's own seconds); null when it cannot be told */
  elapsedMs: number | null
  input: number | null
  output: number | null
  cacheRead: number | null
  cacheCreation: number | null
  model: string | null
  provider: string | null
  /** Claude: the session's running total from the last `cost-state` seen by the end of this turn. Engine: the call's `usd`. */
  costUsd: number | null
}

export interface Turn {
  /** stable across paging: keyed by the turn's first record, never by its position */
  id: string
  source: SessionSource
  user: UserPrompt | null
  /** engine calls: the system prompt of the call (shown collapsed) */
  systemPrompt: string | null
  entries: Entry[]
  footer: TurnFooter
  /** records this turn holds that the conversation does not draw (counted, see Raw) */
  otherRecords: number
  /** an engine call: its number, and the Claude session that it kept ('' when it kept none, D549), which `?call=` reads */
  call: { id: number | null; session: string } | null
  /** engine call whose reply reads as messages (readableCall.ts): said instead of the raw prompt and reply, which stay one click away */
  readable?: ReadableTurn
}

export interface ReadableTurn {
  call: ReadableCall
  /** the reply exactly as the model typed it, for "Show the original" */
  rawReply: string
}

export interface Usage {
  messageId: string | null
  input: number | null
  output: number | null
  cacheRead: number | null
  cacheCreation: number | null
}

/** The sentence of an engine's tool call where Claude's would show what came back, for a call that kept no Claude session. */
export const ENGINE_OUTPUT_NOTE = 'What came back was not kept.'
/** The line of an engine session none of whose calls kept a Claude session (a function agent's calls with the engine setting `keep_sessions` off, D565, which is the
 *  default; a call Codex answered; a call that ran in the owner's folder): the exact record of tool results and thinking exists nowhere, and the view says so instead of
 *  leaving a gap. It is said from the rows alone: a call whose row names a session (`tools.session`) is never "not kept". */
export const ENGINE_NOT_KEPT = 'What its tools answered, and what it thought, was not kept.'
/** The same line for one call, in a session where other calls did keep theirs (D549, D565). */
export const ENGINE_CALL_NOT_KEPT = 'What its tools answered in this call, and what it thought, was not kept.'
/** The same for a call that kept its Claude session (D549): what came back is in that session, which is not read yet. */
export const ENGINE_SESSION_NOTE = 'What came back stands in the steps of this call, which are not loaded.'

export const HANDSHAKE_PROMPT = 'Continue from where you left off.'
export const HANDSHAKE_REPLY = 'No response requested.'

// ---------------------------------------------------------------- small helpers

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const obj = (v: unknown): Record<string, unknown> => (isObj(v) ? v : {})

/** The record type of an event: the wire `kind`, else the record's own `type`. */
const typeOf = (ev: SessionEvent): string => str(ev.kind) || str(obj(ev.raw).type)

const msOf = (ev: SessionEvent): number | null => {
  const t = str(ev.ts) || str(obj(ev.raw).timestamp)
  if (!t) return null
  const ms = Date.parse(t)
  return Number.isFinite(ms) ? ms : null
}

const tsOf = (ev: SessionEvent): string | null => str(ev.ts) || str(obj(ev.raw).timestamp) || null

const baseName = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p

// ---------------------------------------------------------------- tools

/** The badge class of a tool: Read R, Edit E, Bash $, Search S, Web W, anything else T. */
export function toolKind(name: string): ToolKind {
  switch (name) {
    case 'Read':
    case 'NotebookRead':
      return 'read'
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit':
      return 'edit'
    case 'Bash':
    case 'BashOutput':
    case 'KillShell':
    case 'KillBash':
      return 'run'
    case 'Grep':
    case 'Glob':
      return 'search'
    case 'WebFetch':
    case 'WebSearch':
      return 'web'
    default:
      return 'other'
  }
}

/** A field of an input that was too long to keep whole: it is the beginning of its JSON then. */
function inText(input: string, key: string): string | null {
  const said = new RegExp(`"${key}":\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(input)?.[1]
  if (said === undefined) return null
  try {
    return JSON.parse(`"${said}"`) as string
  } catch {
    return said
  }
}

/** The one-line argument of a tool call (ellipsis is the view's job; the full text stays in `title`). */
export function toolSummary(name: string, input: unknown): string {
  const o = obj(input)
  const pick = (...keys: string[]): string | null => {
    for (const k of keys) {
      const v = typeof input === 'string' ? inText(input, k) : o[k]
      if (typeof v === 'string' && v !== '') return v
    }
    return null
  }
  let got: string | null = null
  switch (ownName(name)) {
    case 'Bash':
    case 'run_command':
      got = pick('command')
      break
    case 'Read':
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
    case 'NotebookEdit': {
      const p = pick('file_path', 'path', 'notebook_path')
      got = p === null ? null : baseName(p)
      break
    }
    case 'Grep':
    case 'Glob':
      got = pick('pattern')
      break
    case 'WebFetch':
      got = pick('url')
      break
    case 'WebSearch':
      got = pick('query')
      break
    case 'Task':
    case 'Agent':
      got = pick('description')
      break
    default:
      break
  }
  if (got !== null) return got
  for (const v of Object.values(o)) if (typeof v === 'string' && v !== '') return v
  return ''
}

/** The lines of a text (a closing newline does not make an extra empty line; '' has none). */
function linesOf(text: string): string[] {
  if (text === '') return []
  const parts = text.split('\n')
  if (parts[parts.length - 1] === '') parts.pop()
  return parts
}

/** The lines that a change took out and put in. Those around them that stayed as they were are marked as such: a change names them only to be found. */
function hunkLines(oldText: string, newText: string, hunk: number): DiffLine[] {
  const was = linesOf(oldText)
  const now = linesOf(newText)
  let top = 0
  while (top < was.length && top < now.length && was[top] === now[top]) top++
  let end = 0
  while (end < was.length - top && end < now.length - top && was[was.length - 1 - end] === now[now.length - 1 - end]) end++
  const lines = (list: string[], kind: DiffLine['kind'], from: number, to: number): DiffLine[] => list.slice(from, to).map((text, i) => ({ kind, no: from + i + 1, text, hunk }))
  return [...lines(now, 'same', 0, top), ...lines(was, 'del', top, was.length - end), ...lines(now, 'add', top, now.length - end), ...lines(now, 'same', now.length - end, now.length)]
}

/** The change an Edit, MultiEdit or Write call makes, built from its input (null for any other tool). */
export function diffOf(tool: { name: string; input: unknown }): Diff | null {
  const o = obj(tool.input)
  const file = str(o.file_path) || str(o.path)
  let lines: DiffLine[]
  if (tool.name === 'Edit') {
    lines = hunkLines(str(o.old_string), str(o.new_string), 0)
  } else if (tool.name === 'MultiEdit') {
    const edits = Array.isArray(o.edits) ? o.edits : []
    lines = edits.flatMap((e, i) => hunkLines(str(obj(e).old_string), str(obj(e).new_string), i))
  } else if (tool.name === 'Write') {
    lines = hunkLines('', str(o.content), 0)
  } else {
    return null
  }
  return {
    file,
    added: lines.filter((l) => l.kind === 'add').length,
    removed: lines.filter((l) => l.kind === 'del').length,
    lines,
  }
}

// ---------------------------------------------------------------- usage and labels

/** The usage of a Claude assistant record (or its `message`), null when it reports none. */
export function usageOf(record: unknown): Usage | null {
  const r = obj(record)
  const message = isObj(r.message) ? r.message : r
  const u = message.usage
  if (!isObj(u)) return null
  return {
    messageId: str(message.id) || null,
    input: num(u.input_tokens),
    output: num(u.output_tokens),
    cacheRead: num(u.cache_read_input_tokens),
    cacheCreation: num(u.cache_creation_input_tokens),
  }
}

const contentBlocks = (raw: Record<string, unknown>): unknown[] => {
  const c = obj(raw.message).content
  return Array.isArray(c) ? c : []
}

/** The raw row's type column: `assistant/tool_use`, `user/tool_result`, `system/stop_hook_summary`, `call/identity`. */
export function rawLabel(ev: SessionEvent): string {
  const type = typeOf(ev) || 'record'
  const r = obj(ev.raw)
  let sub = ''
  if (type === 'assistant' || type === 'user') {
    const content = obj(r.message).content
    if (typeof content === 'string') sub = 'text'
    else sub = [...new Set(contentBlocks(r).map((b) => str(obj(b).type) || 'block'))].join(',')
  } else if (type === 'system') {
    sub = str(r.subtype)
  } else if (type === 'call') {
    sub = str(r.fn)
  }
  return sub ? `${type}/${sub}` : type
}

export function thinkingLabel(ms: number | null): string {
  if (ms === null) return 'Thought'
  const s = Math.round(ms / 1000)
  return s < 1 ? 'Thought for <1 s' : `Thought for ${s} s`
}

export function systemLine(r: Record<string, unknown>): string {
  const sub = str(r.subtype)
  if (sub === 'stop_hook_summary') {
    const n = Array.isArray(r.hookInfos) ? r.hookInfos.length : 0
    return n > 0 ? `Stop hook ran (${n})` : 'Stop hook ran'
  }
  const text = sub.replace(/_/g, ' ').trim()
  return text === '' ? 'System record' : text.charAt(0).toUpperCase() + text.slice(1)
}

// ---------------------------------------------------------------- tool results

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((b) => (isObj(b) && b.type === 'text' ? str(b.text) : isObj(b) && b.type === 'image' ? '[image]' : ''))
    .filter((s) => s !== '')
    .join('\n')
}

/** A result carrying the Bash shape ({stdout, stderr} in `toolUseResult`) keeps the two streams apart; any other is its content text. */
export function outputOf(block: Record<string, unknown>, toolUseResult: unknown): ToolOutput {
  const isError = block.is_error === true
  const tur = obj(toolUseResult)
  if (typeof tur.stdout === 'string') {
    return { text: tur.stdout, stderr: str(tur.stderr), isError }
  }
  return { text: resultText(block.content), stderr: '', isError }
}

// ---------------------------------------------------------------- engine calls

interface EngineTool {
  n?: unknown
  name?: unknown
  input?: unknown
  ok?: unknown
}

/** One engine call as a turn: system prompt, the prompt, the reply, then one card per tool call it logged. */
function buildEngineCall(b: Builder, r: Record<string, unknown>, ev: SessionEvent, key: string): void {
  const t = b.turn
  t.user = { text: str(r.prompt), ts: tsOf(ev) ?? (str(r.t) || null) }
  t.systemPrompt = str(r.system) || null
  const blocks: Block[] = []
  const reply = str(r.raw)
  // a call that says what woke it, or whose reply reads as messages, is drawn from those; the whole of it is one press away
  const rc = readCall(r)
  if (rc.trigger || (rc.parsed && rc.messages.length > 0)) t.readable = { call: rc, rawReply: reply }
  else if (reply.trim() !== '') blocks.push({ kind: 'text', id: `m:${key}:reply`, text: reply })
  const toolsObj = obj(r.tools)
  // D549: `tools.session` is the id (a string) of the Claude session the call kept; a call that kept none has null or no key
  const kept = typeof toolsObj.session === 'string' && toolsObj.session !== ''
  const calls: unknown[] = Array.isArray(toolsObj.calls) ? toolsObj.calls : []
  calls.forEach((raw, i) => {
    const c: EngineTool = obj(raw)
    const name = str(c.name)
    const status: ToolStatus = c.ok === true ? 'done' : c.ok === false ? 'failed' : 'unknown'
    blocks.push({
      kind: 'tool',
      id: `m:${key}:tool${i}`,
      toolUseId: String(c.n ?? i),
      name,
      toolKind: toolKind(name),
      summary: toolSummary(name, c.input),
      input: c.input,
      status,
      output: null,
      note: kept ? ENGINE_SESSION_NOTE : ENGINE_OUTPUT_NOTE,
      diff: diffOf({ name, input: c.input }),
      durationMs: null,
      cut: ev.cut === true,
    })
  })
  if (blocks.length > 0) {
    t.entries.push({ kind: 'assistant', id: `m:${key}`, messageId: '', model: str(r.model) || null, ts: tsOf(ev), subagent: false, blocks })
  }
  const tokens = isObj(r.tokens) ? r.tokens : obj(r.usage)
  const seconds = num(r.seconds)
  t.footer = {
    elapsedMs: seconds === null ? null : Math.round(seconds * 1000),
    input: num(tokens.input) ?? num(tokens.input_tokens),
    output: num(tokens.output) ?? num(tokens.output_tokens),
    cacheRead: null,
    cacheCreation: null,
    model: str(r.model) || null,
    provider: str(r.provider) || null,
    costUsd: num(r.usd),
  }
  const id = num(r.id)
  t.call = { id, session: kept ? String(toolsObj.session) : '' }
}

// ---------------------------------------------------------------- build

interface Builder {
  turn: Turn
  times: number[]
  usage: Map<string, Usage>
  lastModel: string | null
}

const emptyFooter = (): TurnFooter => ({
  elapsedMs: null,
  input: null,
  output: null,
  cacheRead: null,
  cacheCreation: null,
  model: null,
  provider: null,
  costUsd: null,
})

const addTo = (acc: number | null, v: number | null): number | null => (v === null ? acc : (acc ?? 0) + v)

function finish(b: Builder): Turn {
  const f = b.turn.footer
  if (b.turn.source === 'claude') {
    for (const u of b.usage.values()) {
      f.input = addTo(f.input, u.input)
      f.output = addTo(f.output, u.output)
      f.cacheRead = addTo(f.cacheRead, u.cacheRead)
      f.cacheCreation = addTo(f.cacheCreation, u.cacheCreation)
    }
    f.model = b.lastModel
    // first -> last in event order (not min/max): one record with a skewed clock does not stretch the turn
    f.elapsedMs = b.times.length >= 2 ? Math.max(0, b.times[b.times.length - 1] - b.times[0]) : null
  }
  return b.turn
}

/** The status of a call that no result answered, from where the loaded events stand in the session. */
const unansweredStatus = (tail: SessionTail): ToolStatus => (tail === 'live' ? 'running' : tail === 'cut' ? 'unloaded' : 'interrupted')

/** Turn the loaded events into the conversation, oldest to newest. `tail` says whether the session is still running: a tool call with no
 *  result is Running only while it is. Never throws on an odd record. */
export function buildConversation(events: SessionEvent[], source: SessionSource, tail: SessionTail): Turn[] {
  const builders: Builder[] = []
  let cur: Builder | null = null
  let cost: number | null = null
  const tools = new Map<string, ToolBlock>()
  const calls: ToolBlock[] = []
  const toolStarts = new Map<string, number>()
  const messages = new Map<string, AssistantEntry>()

  const keyOf = (ev: SessionEvent, i: number): string => {
    const r = obj(ev.raw)
    return str(r.uuid) || (typeof ev.off === 'number' ? `off${ev.off}` : `i${i}`)
  }

  const open = (key: string, user: UserPrompt | null): Builder => {
    const b: Builder = {
      turn: { id: `t:${key}`, source, user, systemPrompt: null, entries: [], footer: { ...emptyFooter(), costUsd: cost }, otherRecords: 0, call: null },
      times: [],
      usage: new Map(),
      lastModel: null,
    }
    builders.push(b)
    cur = b
    return b
  }
  const current = (key: string): Builder => cur ?? open(key, null)

  events.forEach((ev, i) => {
    const key = keyOf(ev, i)
    const type = typeOf(ev)
    const r = obj(ev.raw)

    // both sources: a record the server could not serve is a row at its own position (never only a count under "see Raw")
    if (type === 'unreadable') {
      current(key).turn.entries.push({ kind: 'unreadable', id: `x:${key}`, reason: str(r.reason) })
      return
    }

    if (source === 'engine') {
      if (type !== 'call') {
        current(key).turn.otherRecords += 1
        return
      }
      const b = open(key, null)
      buildEngineCall(b, r, ev, key)
      return
    }

    // ---- Claude records
    if (type === 'cost-state') {
      const total = num(r.totalCostUSD)
      if (total !== null) {
        cost = total
        if (cur) cur.turn.footer.costUsd = total
      }
      return
    }

    if (type === 'user') {
      const content = obj(r.message).content
      const sidechain = r.isSidechain === true
      const list = Array.isArray(content) ? content : []
      const results = list.filter((b) => isObj(b) && b.type === 'tool_result')
      const text =
        typeof content === 'string'
          ? content
          : list
              .map((b) => (isObj(b) && b.type === 'text' ? str(b.text) : isObj(b) && b.type === 'image' ? '[image]' : ''))
              .filter((s) => s !== '')
              .join('\n')
      if (r.isMeta === true && text.trim() === HANDSHAKE_PROMPT) return

      const t = msOf(ev)
      if (results.length === 0 && text.trim() === '') {
        current(key).turn.otherRecords += 1
        return
      }
      if (results.length === 0 && !sidechain) {
        const b = open(key, { text, ts: tsOf(ev) })
        if (t !== null) b.times.push(t)
        return
      }
      const b = current(key)
      if (t !== null) b.times.push(t)
      for (const res of results) {
        const block = obj(res)
        const id = str(block.tool_use_id)
        const tool = tools.get(id)
        if (tool) {
          const out = outputOf(block, r.toolUseResult)
          tool.output = out
          tool.status = obj(r.toolUseResult).interrupted === true ? 'interrupted' : out.isError ? 'failed' : 'done'
          const started = toolStarts.get(id)
          if (started !== undefined && t !== null) tool.durationMs = Math.max(0, t - started)
          if (ev.cut === true) tool.cut = true
        } else {
          b.turn.entries.push({
            kind: 'orphan',
            id: `o:${key}:${id}`,
            toolUseId: id,
            output: outputOf(block, r.toolUseResult),
            cut: ev.cut === true,
            subagent: sidechain,
          })
        }
      }
      if (text.trim() !== '') b.turn.entries.push({ kind: 'user_text', id: `u:${key}`, text, ts: tsOf(ev), subagent: sidechain })
      return
    }

    if (type === 'assistant') {
      const message = obj(r.message)
      const blocks = contentBlocks(r)
      if (blocks.length === 1 && isObj(blocks[0]) && blocks[0].type === 'text' && str(blocks[0].text).trim() === HANDSHAKE_REPLY) return
      const b = current(key)
      const t = msOf(ev)
      if (t !== null) b.times.push(t)
      const mid = str(message.id)
      const mergeKey = mid || `rec:${key}`
      let entry = messages.get(mergeKey)
      if (!entry) {
        entry = { kind: 'assistant', id: `m:${mergeKey}`, messageId: mid, model: str(message.model) || null, ts: tsOf(ev), subagent: r.isSidechain === true, blocks: [] }
        messages.set(mergeKey, entry)
        b.turn.entries.push(entry)
      }
      const usage = usageOf(r)
      if (usage) b.usage.set(mergeKey, usage)
      if (entry.model) b.lastModel = entry.model
      blocks.forEach((raw, bi) => {
        const block = obj(raw)
        const id = `${entry.id}:${key}:${bi}`
        const bt = str(block.type)
        if (bt === 'text') {
          entry.blocks.push({ kind: 'text', id, text: str(block.text) })
        } else if (bt === 'thinking') {
          const ms = num(r.thinkingDurationMs)
          const text = str(block.thinking)
          entry.blocks.push({ kind: 'thinking', id, label: thinkingLabel(ms), text, durationMs: ms, expandable: text.trim() !== '' })
        } else if (bt === 'tool_use') {
          const name = str(block.name)
          const toolUseId = str(block.id)
          const tool: ToolBlock = {
            kind: 'tool',
            id,
            toolUseId,
            name,
            toolKind: toolKind(name),
            summary: toolSummary(name, block.input),
            input: block.input,
            status: 'running',
            output: null,
            note: null,
            diff: diffOf({ name, input: block.input }),
            durationMs: null,
            cut: ev.cut === true,
          }
          entry.blocks.push(tool)
          calls.push(tool)
          if (toolUseId) {
            tools.set(toolUseId, tool)
            if (t !== null) toolStarts.set(toolUseId, t)
          }
        } else {
          entry.blocks.push({ kind: 'other', id, blockType: bt || 'unknown' })
        }
      })
      return
    }

    if (type === 'system') {
      const b = current(key)
      const t = msOf(ev)
      if (t !== null) b.times.push(t)
      b.turn.entries.push({ kind: 'system', id: `s:${key}`, text: systemLine(r) })
      return
    }

    // attachment, bookkeeping, withheld request records, anything this build does not know
    current(key).turn.otherRecords += 1
  })

  // a call is `running` until a result is paired to it; whether that still means "waiting" is the session's state, not the call's
  const unanswered = unansweredStatus(tail)
  for (const call of calls) if (call.status === 'running') call.status = unanswered

  return builders.map(finish)
}
