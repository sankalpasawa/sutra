/** terminalText.ts — what the Terminal tab writes (D891). Pure: transcript events in, one string for xterm.js out. No React, no fetch.
 *
 *  The string only grows while an agent works, in the order things happened, so the view can write just the new end of it. Nothing an agent wrote
 *  reaches the terminal as a control code: `plain` takes them all out, and the only colour codes in the string are the ones made here. */
import type { CallSession, RunningCall } from '../../hooks/useCallSessions'
import { keptBy } from '../../hooks/useCallSessions'
import type { TranscriptLiveCall, TranscriptMessage } from '../../api/sessionFeed'
import { clock, clockSeconds } from '../../lib/when'
import { readCall, replyOf, splitAddressee, who } from './readableCall'
import { HANDSHAKE_PROMPT, HANDSHAKE_REPLY, diffOf, outputOf, systemLine, thinkingLabel, toolKind, toolSummary } from './sessionModel'
import type { SessionEvent, SessionTail } from './sessionModel'

const ESC = '\u001b['
type Paint = (s: string) => string
const paint =
  (code: string): Paint =>
  (s) =>
    s === '' ? '' : `${ESC}${code}m${s}${ESC}0m`
/** The colours are the terminal's own (TerminalView gives each its token). */
const dim = paint('90')
const bold = paint('1')
const green = paint('32')
const red = paint('31')
const amber = paint('33')
const blue = paint('34')
const accent = paint('35')
const soft = paint('37')
const same: Paint = (s) => s
/** A command's output is quieter than what the agent says; a line that gives a verdict has its colour. Only a colour: the words are always there. */
const FAILS = /\b[1-9]\d* (?:failed|failures?|errors?)\b|\b(?:FAILED|FAIL|ERROR|Traceback)\b|\b\w*(?:Error|Exception):/
const PASSES = /\b[1-9]\d* passed\b|\bPASS(?:ED)?\b|^\s*[✓✔]/
const output: Paint = (s) => (FAILS.test(s) ? red(s) : PASSES.test(s) ? green(s) : soft(s))

/** Lines of one output that are written: its first ones and its last ones (a test's verdict is at the end). */
const HEAD_LINES = 10
const TAIL_LINES = 20
/** A file that was read, a prompt, a command: only their start says something. */
const SHORT_LINES = 5
const DIFF_LINES = 12
const LINE_CHARS = 2000

const SEQUENCES = /\u001b\][^\u0007\u001b\n]*(?:\u0007|\u001b\\)?|\u001b[PX^_][^\u001b\n]*(?:\u001b\\)?|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]?|\u001b[ -/]*[0-~]?/g
// what is left of C0 and C1 (tab and newline stay), and the marks that reorder text on the screen
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g

/** A text with nothing in it that a terminal would obey. A bare carriage return is a new line: what was before it stays in sight. */
export function plain(text: string): string {
  return text.replace(SEQUENCES, '').replace(/\r+\n/g, '\n').replace(/\r/g, '\n').replace(CONTROLS, '')
}

/** The output of a program that redraws a line with a bare carriage return (a progress bar), with each such line as it was drawn last. */
const lastDrawing = (text: string): string => text.replace(/\r+\n/g, '\n').replace(/[^\n]*\r(?=[^\n])/g, '')

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const obj = (v: unknown): Record<string, unknown> => (isObj(v) ? v : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

const clip = (line: string): string => (line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS)}…` : line)
const linesOf = (text: string): string[] => plain(text).replace(/\s+$/, '').split('\n').map(clip)
const more = (n: number): string => dim(`  … ${n.toLocaleString('en-US')} more ${n === 1 ? 'line' : 'lines'}, see Conversation`)

/** The lines of a text, indented, `head` from its start and `tail` from its end, with the number left out between them. */
function block(text: string, head: number, tail: number, colour: Paint): string[] {
  const lines = linesOf(text)
  const show = (l: string): string => (l === '' ? '' : `  ${colour(l)}`)
  if (lines.length <= head + tail + 1) return lines.map(show)
  const end = tail === 0 ? [] : lines.slice(lines.length - tail)
  return [...lines.slice(0, head).map(show), more(lines.length - head - tail), ...end.map(show)]
}

const stamp = (ts: string | null | undefined): string => {
  const t = clockSeconds(ts)
  return t === '' ? '' : `${dim(t)} `
}

/** One tool call as a command line, and the change it makes when it edits a file. */
function commandLines(name: string, input: unknown, ts: string | null | undefined): string[] {
  if (toolKind(name) === 'run' && str(obj(input).command) !== '') {
    const [first, ...rest] = linesOf(str(obj(input).command))
    const kept = rest.slice(0, SHORT_LINES - 1).map((l) => `  ${bold(l)}`)
    return [`${stamp(ts)}${green('$')} ${bold(first)}`, ...kept, ...(rest.length > kept.length ? [more(rest.length - kept.length)] : [])]
  }
  const what = linesOf(toolSummary(name, input))[0]
  const diff = diffOf({ name, input })
  const head = `${stamp(ts)}${(toolKind(name) === 'edit' ? amber : blue)(plain(name) || 'Tool')} ${what}`
  if (!diff) return [head]
  const count = `  ${green(`+${diff.added}`)} ${red(`-${diff.removed}`)}`
  const shown = diff.lines.slice(0, DIFF_LINES).map((l) => `  ${(l.kind === 'add' ? green : red)(`${l.kind === 'add' ? '+' : '-'} ${clip(plain(l.text))}`)}`)
  return [head + count, ...shown, ...(diff.lines.length > shown.length ? [more(diff.lines.length - shown.length)] : [])]
}

/** Which of a call's messages the terminal writes itself: none, what the agent was given, or its reply too. */
type Sent = 'none' | 'in' | 'both'
const isRecord = (text: string): boolean => /^\s*\{[^]*\}\s*$/.test(text)
/** An engine's prompt: its state as JSON, then the task; or the note of a picture that came with it. */
const isState = (text: string): boolean => /^(?:STATE:\n|\[Image: source: )/.test(text)

/** A Claude session as terminal lines, in the order of its records. `sent`: the messages of the call are written around it (D892), so the engine's
 *  prompt, and at 'both' the record the agent answered with, are not written a second time. */
export function sessionLines(events: SessionEvent[], tail: SessionTail, sent: Sent = 'none'): string[] {
  const out: string[] = []
  const open = new Map<string, { name: string; line: string }>()
  let latest = '' // the tool call the last line belongs to: a result right below its command needs no label
  for (const ev of events) {
    const r = obj(ev.raw)
    const type = str(ev.kind) || str(r.type)
    if (type === 'unreadable') out.push(dim('A record could not be read'))
    else if (type === 'system') out.push(dim(plain(systemLine(r))))
    else if (type === 'assistant') {
      const content = obj(r.message).content
      for (const raw of Array.isArray(content) ? content : []) {
        const b = obj(raw)
        if (b.type === 'text') {
          let text = str(b.text)
          const reply = sent !== 'none' && isRecord(text) ? replyOf({ raw: text }) : null
          if (reply && sent === 'both') continue
          if (reply) text = readCall({ raw: text }).messages.map((m) => m.text).join('\n') || text
          if (text.trim() === '' || text.trim() === HANDSHAKE_REPLY) continue
          const [first, ...rest] = linesOf(text)
          out.push(`${stamp(ev.ts)}${first}`, ...rest)
          latest = ''
        } else if (b.type === 'thinking') {
          out.push(`${stamp(ev.ts)}${dim(thinkingLabel(typeof r.thinkingDurationMs === 'number' ? r.thinkingDurationMs : null))}`)
          latest = ''
        } else if (b.type === 'tool_use') {
          const lines = commandLines(str(b.name), b.input, ev.ts)
          out.push(...lines)
          latest = str(b.id)
          open.set(latest, { name: str(b.name), line: linesOf(toolSummary(str(b.name), b.input))[0] })
        }
      }
    } else if (type === 'user') {
      const content = obj(r.message).content
      const blocks = (Array.isArray(content) ? content : []).map(obj)
      for (const b of blocks.filter((x) => x.type === 'tool_result')) {
        const id = str(b.tool_use_id)
        const tool = open.get(id)
        open.delete(id)
        const res = outputOf(b, r.toolUseResult)
        const kind = toolKind(tool?.name ?? '')
        if (kind === 'edit' && !res.isError) continue // the change is drawn already
        if (id !== latest) out.push(dim(`  output of ${tool ? clip(tool.line) : 'an earlier command'}:`))
        latest = id
        const [head, last] = kind === 'read' ? [SHORT_LINES, 0] : [HEAD_LINES, TAIL_LINES]
        if (res.text.trim() !== '') out.push(...block(lastDrawing(res.text), head, last, res.isError ? red : kind === 'run' ? output : soft))
        if (res.stderr.trim() !== '') out.push(...block(lastDrawing(res.stderr), head, last, red))
        if (res.text.trim() === '' && res.stderr.trim() === '') out.push(dim('  (no output)'))
      }
      const text = typeof content === 'string' ? content : blocks.map((b) => (b.type === 'text' ? str(b.text) : '')).filter((s) => s !== '').join('\n')
      if (text.trim() === '' || text.trim() === HANDSHAKE_PROMPT || (sent !== 'none' && isState(text))) continue
      const [first, ...rest] = block(text, SHORT_LINES, 0, dim)
      out.push(`${stamp(ev.ts)}${dim('>')}${first.slice(1)}`, ...rest)
      latest = ''
    }
  }
  if (tail === 'ended') for (const t of open.values()) out.push(dim(`  no result came from ${clip(t.line)}`))
  return out
}

/** One engine call that has no Claude session to show: the tools its row names, then its reply unless that is written as the messages it sent (`answered`). */
function rowLines(r: Record<string, unknown>, ts: string | null | undefined, kept: boolean, answered: boolean): string[] {
  const out: string[] = []
  const calls = obj(r.tools).calls
  for (const raw of Array.isArray(calls) ? calls : []) {
    const c = obj(raw)
    out.push(...commandLines(str(c.name), c.input, null))
    if (c.ok === false) out.push(red('  failed'))
  }
  if (out.length > 0) out.push(dim(kept ? '  What came back is in Conversation' : '  The output was not kept'))
  if (answered) return out
  const call = readCall(r)
  const said = call.parsed && call.messages.length > 0 ? call.messages.map((m) => m.text) : [str(r.raw)]
  for (const text of said) {
    if (text.trim() === '') continue
    const [first, ...rest] = block(text, HEAD_LINES, TAIL_LINES, same)
    out.push(`${stamp(ts)}${first.trimStart()}`, ...rest.map((l) => l.replace(/^ {2}/, '')))
  }
  return out
}

/** "user" is the owner of the run, "validator" is code: neither is an agent. */
const nameOf = (role: string): string => plain(role === 'user' ? 'You' : role === 'validator' ? 'Validator' : who(role))
const kindOf = (role: string): string => (role === 'user' ? amber('HUMAN') : role === 'validator' || role === 'system' ? dim('CODE') : blue('AGENT'))

/** One message to the agent (IN: from a human, another agent or the engine's code) or from it (OUT), with who it is from and who it is for. */
function messageLines(m: TranscriptMessage, agent: string): string[] {
  const out = m.who === agent
  const to = m.to.length > 0 ? m.to.map(nameOf).join(', ') : 'the team'
  const head = out ? `${green('OUT')} ${bold(nameOf(m.who))} → ${bold(to)}` : `${amber('IN')}  ${kindOf(m.who)} ${bold(nameOf(m.who))} → ${bold(nameOf(agent))}`
  return [`${stamp(m.ts)}${head}`, ...block(splitAddressee(m.text).text, HEAD_LINES, TAIL_LINES, same)]
}

/** How many messages the team's chat had when a call was made: its row's `inputs` say "35 messages". Null when the row does not say. */
function heardBy(r: Record<string, unknown>): number | null {
  for (const pair of Array.isArray(r.inputs) ? r.inputs : []) {
    const m = Array.isArray(pair) && pair[0] === 'chat' ? /^(\d+) messages/.exec(str(pair[1])) : null
    if (m) return Number(m[1])
  }
  return null
}

const RULE = `${ESC}35m── `
/** The line above a call: its number and the time of the first thing it shows. `layout` draws it on to the edge. */
const rule = (call: number | null, ts: string | null | undefined): string => {
  const at = clock(ts)
  return accent(`── ${call === null ? 'Call' : `Call ${call}`}${at === '' ? '' : ` · ${at}`}`)
}

export interface TerminalInput {
  events: SessionEvent[]
  /** What the agent was told and what it said (D892), oldest first. */
  messages: TranscriptMessage[]
  /** The engine's name of the agent ("identity", "W-3"). */
  agent: string
  /** There are calls before the first of `events`; `windowed`: after the last of them too. */
  earlier: boolean
  windowed: boolean
  source: 'claude' | 'engine'
  tail: SessionTail
  sessions: ReadonlyMap<string, CallSession>
  running: RunningCall | null
  liveCall: TranscriptLiveCall | null
  /** The reply of the running call so far (`growText`): shown for a call that keeps no session. */
  liveText: string
}

/** Everything the terminal shows, as one string with `\n` line ends. */
export function terminalText({ events, messages, agent, earlier, windowed, source, tail, sessions, running, liveCall, liveText }: TerminalInput): string {
  if (source === 'claude') return sessionLines(events, tail).map((l) => `${l}\n`).join('')
  const out: string[] = []
  const session = (id: string, t: SessionTail, sent: Sent): string[] | null => {
    const s = sessions.get(id)
    return s ? [...(s.more ? [dim('  The first steps of this call are not shown')] : []), ...sessionLines(s.events, t, sent)] : null
  }
  const startOf = (id: string): string | null | undefined => sessions.get(id)?.events.find((e) => clock(e.ts) !== '')?.ts
  const begin = (call: number | null, ts: string | null | undefined): void => {
    if (out.length > 0) out.push('')
    out.push(rule(call, ts))
  }
  const lastOf = new Map<string, number>() // a retry continues its session: the session is drawn once, at the newest call that has it
  events.forEach((ev, i) => {
    const k = keptBy(ev.raw)
    if (k && k.session !== '') lastOf.set(k.session, i)
  })
  // a call whose row is here is over, although the file of running calls may still name it for a moment
  const run = running && !events.some((ev) => keptBy(ev.raw)?.call === running.call) ? running : null

  // The messages stand between the calls (D892). A call was made after the first `heardBy` messages of the chat: the ones that came to the agent since
  // it last spoke are what it was called with, and stand under the call's line; the ones before them belong to what is above.
  const heard = events.map((ev) => (ev.kind === 'call' ? heardBy(obj(ev.raw)) : null))
  let at = 0
  const upTo = (id: number): { before: TranscriptMessage[]; given: TranscriptMessage[] } => {
    const from = at
    while (at < messages.length && messages[at].id <= id) at++
    const list = messages.slice(from, at)
    const cut = list.reduce((n, m, i) => (m.who === agent ? i + 1 : n), 0)
    return { before: list.slice(0, cut), given: list.slice(cut) }
  }
  const between = (list: TranscriptMessage[]): void =>
    list.forEach((m, i) => {
      if (m.who !== agent && out.length > 0 && (i === 0 || list[i - 1].who === agent)) out.push('') // a new turn of the talk
      out.push(...messageLines(m, agent))
    })
  /** The agent said something between this call and its next one: that is the call's reply, as it was sent. */
  const answered = (i: number): boolean => {
    const from = heard[i]
    const next = heard.slice(i + 1).find((h) => h !== null) ?? Infinity
    return from !== null && messages.some((m) => m.who === agent && m.id > from && m.id <= next)
  }

  let first = true
  events.forEach((ev, i) => {
    if (ev.kind !== 'call') {
      if (ev.kind === 'unreadable') out.push(dim('A record could not be read'))
      return
    }
    const r = obj(ev.raw)
    const k = keptBy(ev.raw)
    const id = k?.session ?? ''
    if (id !== '' && (lastOf.get(id) !== i || run?.session === id)) return
    const said = heard[i]
    const { before, given } = said === null ? { before: [], given: [] } : upTo(said)
    if (!first || !earlier) between(before)
    first = false
    const known = said !== null && messages.length > 0 && messages[0].id <= said
    const sent: Sent = !known ? 'none' : answered(i) ? 'both' : 'in'
    const lines = id === '' ? null : session(id, 'ended', sent)
    begin(k?.call ?? null, lines ? startOf(id) : ev.ts)
    given.forEach((m) => out.push(...messageLines(m, agent)))
    if (known && given.length === 0) out.push(dim('IN  no new message: it goes on from before'))
    out.push(...(lines ?? rowLines(r, ev.ts, id !== '', sent === 'both')))
  })
  if (windowed) return out.map((l) => `${l}\n`).join('') // an older window: what is newer is not here
  const { before, given } = upTo(Infinity)
  if (!run) between([...before, ...given])
  let end = ''
  if (run) {
    if (!first || !earlier) between(before)
    const lines = run.session ? session(run.session, run.live ? 'live' : 'cut', given.length > 0 ? 'in' : 'none') : null
    begin(run.call, run.session ? startOf(run.session) : null)
    given.forEach((m) => out.push(...messageLines(m, agent)))
    if (lines) out.push(...lines)
    else if (run.session === null && liveCall) end = plain(liveText)
  }
  return out.map((l) => `${l}\n`).join('') + end
}

/** The same without its colours, to copy. */
export const plainTerminal = (text: string): string => text.replace(/\u001b\[\d+m/g, '')

/** The reply so far, made longer by what the server sent now. The server keeps only its last 4,000 characters, so past that the two are joined where they overlap. */
export function growText(had: string, now: string): string {
  if (had === '' || now.startsWith(had)) return now
  const probe = had.slice(-200)
  const at = now.lastIndexOf(probe)
  return at >= 0 ? had + now.slice(at + probe.length) : now
}

// ---- the lines as they fit a terminal of some width ----------------------------------------------------------------------------------------

const STAMP = /^\u001b\[90m\d\d:\d\d:\d\d\u001b\[0m /
const GUTTER = 9 // "14:09:41 "
/** A terminal narrower than this has no room for a column of times: they stand in the line, and what follows is indented by two. */
const GUTTER_MIN_COLS = 40
const TAB = 8

/** The cells a character takes. Too many only wraps a little early; xterm.js itself wraps what is too long. */
function cells(ch: string): number {
  if (/[\p{M}\u200b-\u200d\ufe0f]/u.test(ch)) return 0
  const c = ch.codePointAt(0) ?? 0
  return (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || c >= 0x1f300 ? 2 : 1
}
const cellsOf = (s: string): number => (/^[\x20-\x7e]*$/.test(s) ? s.length : [...s].reduce((n, ch) => n + cells(ch), 0))

/** One line, broken between words. `open` says more of it may come: its last word is then held back, as it may not be whole and would have to move. */
function layLine(line: string, cols: number, open: boolean): string {
  if (line.startsWith(RULE)) return `${line} ${accent('─'.repeat(Math.max(0, cols - cellsOf(line.replace(/\u001b\[\d+m/g, '')) - 1)))}`
  const wide = cols >= GUTTER_MIN_COLS
  const time = STAMP.exec(line)?.[0] ?? ''
  const body = line.slice(time.length)
  const lead = /^ */.exec(body)?.[0] ?? ''
  if (body === '') return time
  const first = time !== '' ? time + lead : wide ? ' '.repeat(GUTTER) + lead : lead
  const next = ' '.repeat(wide ? GUTTER : time === '' ? 0 : 2) + lead
  const parts = body.slice(lead.length).match(/\u001b\[\d+m|[ \t]+|[^ \t\u001b]+/g) ?? []
  if (open && parts.length > 0 && !/^[ \t\u001b]/.test(parts[parts.length - 1])) parts.pop()
  let out = first
  let room = Math.max(1, cols - (time !== '' ? GUTTER : wide ? GUTTER : 0) - lead.length)
  const roomNext = Math.max(1, cols - next.length)
  let col = 0
  let gap = 0
  const turn = (): void => {
    out += `\n${next}`
    room = roomNext
    col = 0
    gap = 0
  }
  for (const p of parts) {
    if (p[0] === '\u001b') out += p
    else if (p[0] === ' ' || p[0] === '\t') for (const ch of p) gap += ch === '\t' ? TAB - ((col + gap) % TAB) : 1
    else {
      const w = cellsOf(p)
      if (col === 0) gap = Math.min(gap, room >> 1) // the line's own indent, never most of a narrow terminal
      else if (col + gap + w > room) turn()
      out += ' '.repeat(gap)
      col += gap
      gap = 0
      if (col + w <= room) {
        out += p
        col += w
      } else
        for (const ch of p) { // one word longer than a line: a path, a link
          const n = cells(ch)
          if (col > 0 && col + n > room) turn()
          out += ch
          col += n
        }
    }
  }
  return out
}

/** `text` for a terminal of `cols` columns: words stay whole, the times have a column of their own, and a longer text gives a longer result with the
 *  same start, so the view can go on writing only the new end. Each function made here remembers the whole lines it did last. */
export function layouter(): (text: string, cols: number) => string {
  let done = { cols: 0, text: '', out: '' }
  return (text, cols) => {
    if (done.cols !== cols || !text.startsWith(done.text)) done = { cols, text: '', out: '' }
    const end = text.lastIndexOf('\n') + 1
    if (end > done.text.length) {
      const fresh = text.slice(done.text.length, end - 1).split('\n').map((l) => `${layLine(l, cols, false)}\n`)
      done = { cols, text: text.slice(0, end), out: done.out + fresh.join('') }
    }
    return end === text.length ? done.out : done.out + layLine(text.slice(end), cols, true)
  }
}
