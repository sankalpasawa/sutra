import { choiceLabel } from '../../../api/engineSettings'
import type { SandboxInfo } from '../../../api/sandbox'
import type { EngineForm, EngineRow, EngineSettings, EngineValue } from '../../../api/engineSettings'

/** How one engine setting is said on this page: its name, what it does, its unit, and how wide its number is. */
export interface FieldWords {
  field: string
  label: string
  hint?: string
  before?: string
  unit?: string
  width?: number
  empty?: string
  /** How much of what is stored makes one of the page's unit: 60 seconds are a minute, a thousand million bytes are a GB. */
  factor?: number
}
export interface EngineGroup {
  id: string
  title: string
  fields: ReadonlyArray<FieldWords>
  /** The group in a few words, while it is closed. */
  now: (v: (field: string) => EngineForm[string] | undefined) => string
}

const GB = 1_000_000_000
const on = (v: unknown): boolean => v === true
const both = (list: Array<[boolean, string]>): string => {
  const names = list.filter(([yes]) => yes).map(([, name]) => name)
  if (names.length === 0) return 'all of it is off'
  const words = names.length === 1 ? `${names[0]} on` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} are on`
  return names.length === 1 ? words.replace(/ on$/, ' are on') : words
}

export const ENGINE_GROUPS: ReadonlyArray<EngineGroup> = [
  {
    id: 'money',
    title: 'Money and time',
    fields: [
      { field: 'usd_budget', label: 'Budget of a run', hint: 'You can change it before each start. What the calls would cost at API prices; your plan pays, nobody is billed this.', before: '$', width: 72 },
      { field: 'usd_cap', label: 'Never spend more than', hint: 'The work stops here, whatever the budget says.', before: '$', width: 72, empty: 'none' },
      { field: 'builder_timeout', label: 'Time for one builder', hint: 'A longer call is stopped and tried once more. 0 is no limit.', unit: 'minutes', width: 72, factor: 60 },
      { field: 'delay', label: 'Rest between two calls', unit: 'seconds', width: 72 },
    ],
    now: (v) => `$${v('usd_budget') ?? '?'} a run, ${v('usd_cap') ? `never more than $${v('usd_cap')}` : 'no hard stop'}`,
  },
  {
    id: 'planning',
    title: 'Planning',
    fields: [
      { field: 'output', label: 'What to make', hint: 'A page, a program, a report. The team can decide, or you do.' },
      { field: 'realization', label: 'Plan how each result is made', hint: 'The Planner writes it down, and a judge reads it before the building begins.' },
      { field: 'max_cycles', label: 'Rounds of a run, at most', hint: 'One round is planning, building and checking. Then you are asked.', unit: 'rounds', width: 64 },
      { field: 'bargain_minutes', label: 'Time to agree on the money', hint: 'The Planner and the Budget Manager talk no longer than this.', unit: 'minutes', width: 64 },
      { field: 'bargain_calls', label: 'Calls to agree, at most', unit: 'calls', width: 64 },
      { field: 'max_turns', label: 'Turns in one round, at most', unit: 'turns', width: 64 },
    ],
    now: (v) => `${v('output') === 'auto' ? 'the team decides what to make' : 'you decide what is made'}, ${v('max_cycles') ?? '?'} rounds at most`,
  },
  {
    id: 'building',
    title: 'Building',
    fields: [
      { field: 'parallel_builders', label: 'Builders at the same time', hint: 'More is faster, and uses the plan faster. 1 to 4.' },
      { field: 'workspace', label: 'Builders may read the working folder', hint: 'About 3,000 more tokens for each call.' },
      { field: 'agent_max_files', label: 'Files in a builder’s folder, at most', hint: 'A stop for a build that runs away. What it installs does not count.', unit: 'files', width: 84 },
      { field: 'agent_max_bytes', label: 'Size of a builder’s folder, at most', unit: 'GB', width: 64, factor: GB },
      { field: 'tap_min', label: 'Smallest thing to tap on a phone', hint: 'The Reviewer sends smaller buttons back.', unit: 'px', width: 64 },
    ],
    now: (v) => (String(v('parallel_builders')) === '1' ? 'one builder at a time' : `${v('parallel_builders') ?? '?'} builders at the same time`),
  },
  {
    id: 'checking',
    title: 'Checking',
    fields: [
      { field: 'reviewer', label: 'The Reviewer writes a note about each run', hint: 'One more call. You read it in the run report.' },
      { field: 'reviewer_wait', label: 'Wait for that note', hint: 'A later note is dropped. 0 is no waiting.', unit: 'seconds', width: 64 },
      { field: 'artifact_schema', label: 'Check the shape of every file', hint: 'Each file must fit its template.' },
    ],
    now: (v) => `${on(v('reviewer')) ? 'a note' : 'no note'} about each run, ${on(v('artifact_schema')) ? 'and the shape of every file' : 'files in any shape'}`,
  },
  {
    id: 'memory',
    title: 'Memory and reuse',
    fields: [
      { field: 'memory', label: 'Remember lessons', hint: 'What went wrong once is told to the next run.' },
      { field: 'workflow_templates', label: 'Templates for workflows', hint: 'The Planner writes which files a workflow makes, and each one is checked against it.' },
      { field: 'template_choice', label: 'The Planner chooses the template', hint: 'It takes one from the Library, adds to it, or says why a new one is needed.' },
      { field: 'template_library', label: 'Templates for whole results', hint: 'A builder follows one from the Library. The shape of every file is then checked too.' },
      { field: 'workflow_skills', label: 'Skills', hint: 'A builder reads what others learned.' },
    ],
    now: (v) => both([[on(v('memory')), 'lessons'], [on(v('workflow_templates')), 'templates'], [on(v('workflow_skills')), 'skills']]),
  },
  {
    id: 'answers',
    title: 'Answers and records',
    fields: [
      { field: 'decide_for_me', label: 'Decide for me', hint: 'The team takes its own best answer to its questions and tells you.' },
      { field: 'rates', label: 'Put a price on what goes out', hint: 'Each mail and each Slack message counts with a fixed price. Off: they count as free.' },
      { field: 'slim', label: 'Shorter instructions', hint: 'Fewer tokens in each call.' },
      { field: 'chat_full_chars', label: 'Keep a chat in full, up to', hint: 'Longer ones are summed up.', unit: 'letters', width: 84 },
      { field: 'keep_sessions', label: 'Keep each worker’s Claude session', hint: 'You can open it in Claude Code later. It takes room on the disk, and nobody clears it.' },
    ],
    now: (v) => `${on(v('decide_for_me')) ? 'it decides for you' : 'it asks you'}, and ${on(v('keep_sessions')) ? 'keeps each session' : 'keeps no sessions'}`,
  },
]

const KNOWN = new Set(ENGINE_GROUPS.flatMap((g) => g.fields.map((f) => f.field)))
/** The engine may list a setting this page has no words for: it is shown by its own name, in the last group, never dropped. */
export const strangers = (rows: ReadonlyArray<EngineRow>): FieldWords[] => rows.filter((r) => !KNOWN.has(r.field)).map((r) => ({ field: r.field, label: r.field.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) }))

/** Pure: a stored value as the page writes it: "1" for 1000000000 bytes in GB, "10,000" for ten thousand files. */
export const shownIn = (w: FieldWords, v: string): string => {
  const n = Number(v)
  if (v.trim() === '' || !Number.isFinite(n)) return v
  return (w.factor ? Math.round((n / w.factor) * 1000) / 1000 : n).toLocaleString('en-US', { maximumFractionDigits: 3 })
}
/** Pure: why the engine did not take a value, in the unit of the page. */
export const refusedWords = (w: FieldWords, r: { side?: 'least' | 'most'; limit?: number }): string =>
  r.limit === undefined ? 'This value is not taken.' : `The ${r.side} is ${w.before ?? ''}${shownIn(w, String(r.limit))}${w.unit ? ` ${w.unit}` : ''}.`
/** Pure: what was typed as the engine stores it. A text that is no number is handed on, so the check names it. */
export const storedFrom = (w: FieldWords, v: string): string => {
  const text = v.trim().replace(/,(?=\d{3})/g, '')
  const n = Number(text)
  return w.factor && text !== '' && Number.isFinite(n) ? String(Math.round(n * w.factor)) : text
}

/** Pure: what a setting would be without the change of this layer: the value for every team, or the one the app came with. */
export function belowOf(s: EngineSettings, field: string): EngineValue {
  const global = s.department ? s.global?.[field] : undefined
  return global !== undefined ? global : (s.defaults[field] ?? null)
}

const said = (w: FieldWords | undefined, v: EngineValue | undefined, settings: EngineSettings, field: string): string => {
  if (field === 'workspace') return v === 'off' ? 'off' : 'on'
  if (v === null || v === undefined || v === '') return 'none'
  if (typeof v === 'boolean') return v ? 'on' : 'off'
  if (field === 'output') return choiceLabel(field, String(v), settings).toLowerCase()
  return w ? `${w.before ?? ''}${shownIn(w, String(v))}${w.unit ? ` ${w.unit}` : ''}` : String(v)
}

/** Pure: what is changed and not saved, in one line: "Builders at the same time: 4, instead of 3". */
export function changeWords(settings: EngineSettings, body: { set: Record<string, EngineValue>; unset: string[] }): string {
  const fields = [...Object.keys(body.set), ...body.unset]
  if (fields.length !== 1) return `${fields.length} settings are changed`
  const [field] = fields
  const w = ENGINE_GROUPS.flatMap((g) => g.fields).find((f) => f.field === field)
  const next = field in body.set ? body.set[field] : belowOf(settings, field)
  return `${w?.label ?? field}: ${said(w, next, settings, field)}, instead of ${said(w, settings.effective[field], settings, field)}`
}

const SEND: Record<string, string> = { 'dry-run': 'practice only, no mail goes out', mock: 'practice only, with made-up answers', live: 'real mail, after your yes in each run' }
const forced = (v: EngineValue | undefined): string => (v === null || v === undefined ? 'the app decides' : v ? 'always on' : 'always off')

/** Pure: what no page can change, in words. A locked setting without words here is shown by its own name. */
export function lockedRows(settings: EngineSettings): Array<[string, string]> {
  const v = (f: string): EngineValue | undefined => settings.effective[f]
  const words: Record<string, [string, string]> = {
    send_mode: ['Mail of a run', SEND[String(v('send_mode'))] ?? String(v('send_mode'))],
    send_cap: ['Mails in a run, at most', String(v('send_cap'))],
    milestone_emails: ['Mail at a milestone', on(v('milestone_emails')) ? 'on' : 'off'],
    test_email: ['Address for a test mail', String(v('test_email') || 'not set')],
    test_slack_target: ['Slack channel for a test', String(v('test_slack_target') || 'not set')],
    chrome: ['Chrome', String(v('chrome') || 'found by itself')],
    agent_tools: ['Tools of a builder', forced(v('agent_tools'))],
    memory_test_lessons: ['Test lessons', on(v('memory_test_lessons')) ? 'on' : 'off'],
    force_audit_fail: ['Forced faults', v('force_audit_fail') ? `${v('force_audit_fail')} in a run` : 'off'],
    force_audit_note: ['Note of a forced fault', String(v('force_audit_note') || 'none')],
  }
  return settings.locked.filter((f) => f !== 'sandbox').map((f) => words[f] ?? [f, String(v(f) ?? 'not set')])
}

/** Pure: the safety group in a few words, while it is closed: what is true now, never what is set. */
export function safetyWords(sandbox: SandboxInfo | null, settings: EngineSettings): string {
  const room = !sandbox ? 'the closed room is not read yet' : sandbox.bypass.on ? 'real runs are not in the closed room' : sandbox.state === 'ready' ? 'the closed room is ready' : 'the closed room needs a look'
  return `${room}, ${settings.effective.send_mode === 'live' ? 'mail goes out after your yes' : 'a run sends no mail by itself'}`
}
