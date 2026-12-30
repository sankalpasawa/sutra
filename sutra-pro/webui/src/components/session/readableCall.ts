/** readableCall.ts — one engine call (a `calls.jsonl` row, as the session feed sends it in `event.raw`) in, what a person can read out.
 *  Pure: no React, no fetch, no model call. It only rearranges what the call already recorded; it never rewrites an agent's words.
 *
 *  Why it exists: the agent panel drew a function agent's turn as the raw prompt (`STATE:` and a JSON block of up to 490,000 characters)
 *  and the raw reply (JSON, or prose then JSON, or JSON in a ```json fence). The engine already keeps two cleaner fields on the same row:
 *    - `reply`:  the reply, parsed into an object (`say`, `to_requester`, `human_output`, `reason`, `ready_now`, ...);
 *    - `inputs`: a short summary of what the call was given, as [label, text] pairs (`['charter', 'Pulse: 30 done-when items']`).
 *  This file turns those into: the messages (who each is for, and its text), labelled details, and the "given" lines. When neither field
 *  is usable it says so (`parsed: false`) and the view shows the raw text exactly as before: nothing is ever hidden, and the Raw tab is untouched.
 */

import { FLOW } from '../../lib/addressed'
import { JOB, isJob } from '../../lib/faces'

/** One message of the call: `to` is who it is for ("You", "Priority", "W-4"), null when the call does not say. */
export interface ReadableMessage {
  to: string | null
  text: string
}

/** One labelled fact: a detail of the reply, or one line of what the call was given. */
export interface ReadableDetail {
  label: string
  value: string
}

/** What the call was answering, read from its own prompt:
 *  - `chat`:  a function agent's prompt ends its CHAT with the latest message (`[188] Requester (you): Option 3`);
 *  - `task`:  a builder's first try carries `YOUR WORKFLOW: {"name": ..., "purpose": ...}`;
 *  - `retry`: a builder's later try opens with `ATTEMPT 3 OF 3. THESE CHECKS FAILED ...`. */
export interface ReadableTrigger {
  kind: 'chat' | 'task' | 'retry'
  /** who wrote it (a role as the chat names it: "Requester (you)", "Identity", "W-14 Builder"), null for a task or a retry */
  from: string | null
  /** who it is for, when it starts with "@Name" */
  to: string | null
  /** a task's name, or "Try 3 of 3"; empty for a chat message */
  title: string
  text: string
}

export interface ReadableCall {
  /** the agent that made the call (the row's `fn`: "identity", "W-16") */
  from: string
  trigger: ReadableTrigger | null
  messages: ReadableMessage[]
  details: ReadableDetail[]
  given: ReadableDetail[]
  /** false: no structured reply was found; `messages` then holds the raw reply text as one message */
  parsed: boolean
}

// ---------------------------------------------------------------- small helpers

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const filled = (v: unknown): boolean => !(v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && v.length === 0))

/** "needs_revision" -> "Needs revision" */
const words = (s: string): string => {
  const t = s.replace(/_/g, ' ').trim().toLowerCase()
  return t === '' ? '' : t.charAt(0).toUpperCase() + t.slice(1)
}

// ---------------------------------------------------------------- who

const STEP = new RegExp(`^${FLOW}`)

/** The name the app shows for a role: its job ("audit" is the Reviewer). The Requester is "You"; a builder is its step ("W-14 Builder" -> "W-14"); an unknown role is shown as written. */
export function who(role: string): string {
  const t = role.trim()
  const k = t.toLowerCase()
  if (k === 'you' || k.startsWith('requester')) return 'You'
  if (isJob(k)) return JOB[k]
  const step = STEP.exec(t)
  if (step) return step[0]
  return t
}

// ---------------------------------------------------------------- the reply

/** The reply as an object: the engine's own parsed `reply`, else the JSON found inside `raw` (plain JSON, prose then JSON, or a ```json
 *  fence: in all three the object runs from the first `{` to the last `}`). Null when there is none. */
export function replyOf(row: unknown): Obj | null {
  const r = isObj(row) ? row : {}
  if (isObj(r.reply)) return r.reply
  const raw = str(r.raw)
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    const v: unknown = JSON.parse(raw.slice(start, end + 1))
    return isObj(v) ? v : null
  } catch {
    return null
  }
}

/** A leading "@Name" (and a "Builder" after a step's id) is who the text is for: "@W-4 Builder Envelope check..." -> to "W-4". The Requester is "You". */
const AT = /^@([A-Za-z][\w-]*(?:\.\d+)*)(?:\s+Builder\b)?[\s:,]*/

export function splitAddressee(text: string): ReadableMessage {
  const t = text.trim()
  const m = AT.exec(t)
  if (!m) return { to: null, text: t }
  const name = m[1]
  return { to: name === 'Requester' ? 'You' : name, text: t.slice(m[0].length).trim() }
}

/** The messages of a reply, in the order a reader needs them:
 *  - Identity writes to two audiences in one call: `to_requester` (you) and `to_agents` (the team);
 *  - a builder writes `human_output` for a person and `say` for the team: the person's version is the message, the team's goes to the details;
 *  - everyone else has one `say`. A `say` without "@Name" is for the agent named in `next`, when there is one. */
export function messagesOf(reply: Obj): ReadableMessage[] {
  const out: ReadableMessage[] = []
  const toYou = str(reply.to_requester)
  if (toYou.trim() !== '') {
    const m = splitAddressee(toYou)
    out.push({ to: 'You', text: m.text })
  }
  const toTeam = str(reply.to_agents)
  if (toTeam.trim() !== '') out.push(splitAddressee(toTeam))
  const human = str(reply.human_output)
  const say = str(reply.say)
  if (human.trim() !== '') {
    out.push({ to: 'You', text: human.trim() })
  } else if (say.trim() !== '') {
    const m = splitAddressee(say)
    out.push(m.to === null && str(reply.next) !== '' ? { to: str(reply.next), text: m.text } : m)
  }
  return out
}

/** What an answer says as far as it has come: the agents answer in JSON whose first field is what they say, and it may stop in the middle of it.
 *  '' for JSON that says nothing yet. */
const SAID = /^\s*(?:```(?:json)?\s*)?\{\s*"say"\s*:\s*"((?:[^"\\]|\\.)*)/
export function saidIn(answer: string): string {
  const said = SAID.exec(answer)?.[1]
  if (said === undefined) return /^\s*[{[`]/.test(answer) ? '' : answer
  try {
    return JSON.parse(`"${said}"`) as string
  } catch {
    return said
  }
}

// ---------------------------------------------------------------- details

/** What the review words mean, for Audit's findings and quality checks. */
const VERDICT: Record<string, string> = {
  PASS: 'passed',
  PASS_WITH_WARNING: 'passed with a warning',
  NEEDS_REVISION: 'need work',
  BLOCKED_BY_EVIDENCE: "couldn't be checked",
  FAIL: 'failed',
}

/** "10 passed, 12 passed with a warning, 4 need work": a list of objects counted by one of their fields, in first-seen order. */
function countBy(list: unknown[], field: string, names: Record<string, string> = {}): string {
  const counts = new Map<string, number>()
  for (const x of list) {
    const k = isObj(x) ? str(x[field]) : ''
    if (k !== '') counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  return [...counts].map(([k, n]) => `${n} ${names[k] ?? words(k).toLowerCase()}`).join(', ')
}

const joinList = (v: unknown): string => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x) : '')).filter(Boolean).join(', ') : '')

/** Each field this view knows, in the order it is shown: its label and how its value reads. A field the reply does not fill is left out. */
const FIELDS: { key: string; label: string; read: (v: unknown, reply: Obj) => string }[] = [
  { key: 'decision', label: 'Decision', read: (v) => ({ GRANT: 'Granted', COUNTER: 'Counter-offer', REFUSE: 'Refused' })[str(v)] ?? words(str(v)) },
  { key: 'act', label: 'Action', read: (v) => words(str(v)) },
  { key: 'question', label: 'Question', read: str },
  { key: 'ready_now', label: 'Ready now', read: joinList },
  {
    key: 'holds',
    label: 'Waiting',
    read: (v) => (Array.isArray(v) ? v.filter(isObj).map((h) => `${str(h.id)}: ${str(h.missing)}`).join('; ') : ''),
  },
  { key: 'order', label: 'Run order', read: joinList },
  { key: 'workflows', label: 'Workflows', read: (v) => (Array.isArray(v) ? v.filter(isObj).map((w) => str(w.name) || str(w.id)).filter(Boolean).join(', ') : '') },
  { key: 'left_out', label: 'Left out', read: (v) => (Array.isArray(v) ? `items ${v.filter(isObj).map((x) => String(x.item ?? '?')).join(', ')}` : '') },
  { key: 'findings', label: 'Findings', read: (v) => (Array.isArray(v) ? countBy(v, 'verdict', VERDICT) : '') },
  { key: 'rubric', label: 'Quality checks', read: (v) => (Array.isArray(v) ? countBy(v, 'verdict', VERDICT) : '') },
  { key: 'check', label: 'New check', read: (v) => (isObj(v) ? [words(str(v.type)), str(v.target)].filter(Boolean).join(': ') : '') },
  { key: 'item_status', label: 'Checklist items', read: (v) => (Array.isArray(v) ? countBy(v, 'status') : '') },
  { key: 'blocked', label: 'Blocked', read: (v, reply) => (v === true ? str(reply.blocked_reason) || 'Yes' : '') },
  { key: 'read', label: 'What it read', read: str },
  { key: 'rule', label: 'Rule it followed', read: str },
  { key: 'reason', label: 'Why', read: str },
  { key: 'also', label: 'Also asked', read: (v) => (Array.isArray(v) ? v.filter(isObj).map((a) => `${words(str(a.to))}: ${str(a.do)}`).join('; ') : '') },
]

/** The labelled details of a reply. A builder's `say` (its words to the team) is a detail, because its `human_output` is the message. */
export function detailsOf(reply: Obj): ReadableDetail[] {
  const out: ReadableDetail[] = []
  for (const f of FIELDS) {
    const v = reply[f.key]
    if (!filled(v)) continue
    const value = f.read(v, reply).trim()
    if (value !== '') out.push({ label: f.label, value })
  }
  if (str(reply.human_output).trim() !== '' && str(reply.say).trim() !== '') out.push({ label: 'Told the team', value: splitAddressee(str(reply.say)).text })
  return out
}

// ---------------------------------------------------------------- what the call was given

const GIVEN_LABEL: Record<string, string> = { ledger: 'Budget' }
/** Inputs that are not a summary: the task is the prompt itself (the trigger shows it). */
const GIVEN_SKIP = new Set(['task'])
/** A line that carries a JSON object or list is part of the prompt, not a summary of it: it is not shown. */
const LOOKS_JSON = /[[{]\s*["{[]/
/** "18 registered: W-1 done, W-2 done, ..., W-18 held": a list of steps and their states. */
const STEP_LIST = /^([^:]*?):\s*((?:W-[\d.]+ [a-z_]+(?:,\s*)?)+)$/

/** One given value, short: up to its first ";" (the rest lists item by item), and a list of step states counted:
 *  "18 registered: W-1 done, ..., W-18 held" -> "18 registered (15 done, 2 running, 1 held)". */
function shortGiven(value: string): string {
  const s = (value.split(';')[0] ?? '').trim()
  const m = STEP_LIST.exec(s)
  if (!m) return s
  const counts = new Map<string, number>()
  for (const x of m[2].matchAll(/W-[\d.]+ ([a-z_]+)/g)) counts.set(x[1], (counts.get(x[1]) ?? 0) + 1)
  return `${m[1]} (${[...counts].map(([k, n]) => `${n} ${k}`).join(', ')})`
}

/** The call's `inputs` ([label, text] pairs the engine wrote) as short lines: what the agent was looking at, instead of the whole `STATE:`
 *  prompt. Only the first line of each value is kept (some values are the opening of a prompt section), a line holding JSON is dropped,
 *  the ledger's own "budget " prefix is not repeated after the label "Budget", and long lists are cut or counted (`shortGiven`). */
export function givenOf(row: unknown): ReadableDetail[] {
  const inputs = isObj(row) ? row.inputs : undefined
  if (!Array.isArray(inputs)) return []
  const out: ReadableDetail[] = []
  for (const pair of inputs) {
    if (!Array.isArray(pair) || pair.length < 2) continue
    const key = str(pair[0])
    let value = (str(pair[1]).trim().split('\n')[0] ?? '').trim()
    if (key === '' || value === '' || GIVEN_SKIP.has(key) || LOOKS_JSON.test(value)) continue
    if (key === 'ledger') value = value.replace(/^budget\s+/i, '')
    value = shortGiven(value)
    if (value !== '') out.push({ label: GIVEN_LABEL[key] ?? words(key), value })
  }
  return out
}

// ---------------------------------------------------------------- what the call was answering

const TURN = '\nYOUR TURN:'
const CHAT_LINE = /^\[\d+\] ([^:\n]+): ?/
const RETRY = /^\s*ATTEMPT (\d+) OF (\d+)\.[^\n]*\n/
const WORKFLOW = /^YOUR WORKFLOW: (.+)$/m

/** What woke the agent, from its own prompt (see `ReadableTrigger`). Null when the prompt has no `YOUR TURN:` or none of the three shapes.
 *  It only searches: a 490,000-character prompt costs one `lastIndexOf` and a walk back over the lines before it. */
export function triggerOf(row: unknown): ReadableTrigger | null {
  const prompt = str(isObj(row) ? row.prompt : undefined)
  const at = prompt.lastIndexOf(TURN)
  if (at === -1) return null
  const turn = prompt.slice(at + TURN.length)

  const retry = RETRY.exec(turn)
  if (retry) {
    // the failed checks are "- " lines; the first one is enough to say what failed, the full list is in the original
    const failed = turn.slice(retry[0].length).split('\n').find((l) => l.startsWith('- ')) ?? ''
    return { kind: 'retry', from: null, to: null, title: `Try ${retry[1]} of ${retry[2]}`, text: `The last try failed: ${failed.slice(2).trim()}` }
  }

  const wf = WORKFLOW.exec(turn)
  if (wf) {
    let name = ''
    let purpose = ''
    try {
      const v: unknown = JSON.parse(wf[1])
      if (isObj(v)) {
        name = str(v.name)
        purpose = str(v.purpose)
      }
    } catch {
      name = /"name":\s*"([^"]*)"/.exec(wf[1])?.[1] ?? ''
    }
    if (name !== '' || purpose !== '') return { kind: 'task', from: null, to: null, title: name, text: purpose }
  }

  // the last chat message before YOUR TURN: walk back to the nearest line that opens a message; it runs to the first blank line
  const before = prompt.slice(0, at).split('\n')
  for (let i = before.length - 1; i >= 0; i--) {
    const m = CHAT_LINE.exec(before[i])
    if (!m) continue
    const rest: string[] = [before[i].slice(m[0].length)]
    for (let j = i + 1; j < before.length && before[j].trim() !== ''; j++) rest.push(before[j])
    const msg = splitAddressee(rest.join('\n'))
    return { kind: 'chat', from: m[1].trim(), to: msg.to, title: '', text: msg.text }
  }
  return null
}

// ---------------------------------------------------------------- the whole call

/** One call, readable. With no structured reply, the raw reply text is the one message and `parsed` is false: the view shows it as before. */
export function readCall(row: unknown): ReadableCall {
  const from = str(isObj(row) ? row.fn : undefined)
  const trigger = triggerOf(row)
  const given = givenOf(row)
  const reply = replyOf(row)
  if (reply === null) {
    const raw = str(isObj(row) ? row.raw : undefined).trim()
    return { from, trigger, messages: raw === '' ? [] : [{ to: null, text: raw }], details: [], given, parsed: false }
  }
  return { from, trigger, messages: messagesOf(reply), details: detailsOf(reply), given, parsed: true }
}
