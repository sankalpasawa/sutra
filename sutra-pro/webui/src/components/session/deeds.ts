/** What an agent did, in words: one line for each thing ("Read price.ts", "62 lines"). Pure. */
import type { IconName } from '../ui/Icon'
import { count } from '../../screens/reports/words'
import { fmtDuration } from './format'
import type { ToolBlock, ToolKind } from './sessionModel'

export interface Deed {
  icon: IconName
  /** What was done, and to what: "Read", "price.ts". A command is drawn as code. */
  verb: string
  what: string
  code: boolean
  /** What came of it; '' when the record does not say. */
  sub: string
  bad: boolean
}

const ICON: Record<ToolKind, IconName> = { read: 'file', edit: 'pen', run: 'term', search: 'search', web: 'globe', other: 'wand' }
/** The words of a thing that is done, and of the same while it goes on. */
const WORDS: Record<string, readonly [string, string]> = {
  Read: ['Read', 'Reading'],
  NotebookRead: ['Read', 'Reading'],
  Write: ['Wrote', 'Writing'],
  Edit: ['Changed', 'Changing'],
  MultiEdit: ['Changed', 'Changing'],
  NotebookEdit: ['Changed', 'Changing'],
  Bash: ['Ran', 'Running'],
  run_command: ['Ran', 'Running'],
  Grep: ['Looked for', 'Looking for'],
  Glob: ['Looked for files named', 'Looking for files named'],
  WebFetch: ['Read', 'Reading'],
  WebSearch: ['Searched the web for', 'Searching the web for'],
  Skill: ['Used the skill', 'Using the skill'],
  Task: ['Gave to a helper:', 'A helper does:'],
  Agent: ['Gave to a helper:', 'A helper does:'],
  TodoWrite: ['Wrote down its next steps', 'Writing down its next steps'],
  page_check: ['Tried the page out', 'Trying the page out'],
}
const QUOTED = new Set(['Grep', 'Glob', 'WebSearch'])

/** A tool that comes from somewhere else has the name of its place before its own: "mcp__sutra_page__page_check". */
export const ownName = (name: string): string => (name.startsWith('mcp__') ? (name.split('__').pop() ?? name) : name)

const linesIn = (text: string): number => (text.trim() === '' ? 0 : text.replace(/\n+$/, '').split('\n').length)

/** What a search found: files, or places inside them ("price.ts:12:…"). */
function found(name: string, text: string): string {
  if (/^No (matches|files) found/i.test(text.trim()) || text.trim() === '') return 'nothing found'
  const files = /^Found (\d+) files?\b/.exec(text)
  if (files) return count(Number(files[1]), 'file')
  const n = linesIn(text)
  return name === 'Grep' && text.split('\n').some((l) => /:\d+(?:[:-]|$)/.test(l)) ? count(n, 'place') : count(n, 'file')
}

/** What came of a call that ended well. */
function outcome(name: string, tool: ToolBlock): string {
  if (tool.diff) {
    const { added, removed } = tool.diff
    if (name === 'Write') return count(added, 'line')
    return [added > 0 ? count(added, 'new line') : '', removed > 0 ? `${removed.toLocaleString('en-US')} taken out` : ''].filter(Boolean).join(', ')
  }
  const out = tool.output
  if (tool.toolKind === 'run' && tool.durationMs !== null && tool.durationMs >= 1000) return fmtDuration(tool.durationMs)
  if (!out || tool.cut) return ''
  if (tool.toolKind === 'search') return found(name, out.text)
  return name === 'Read' && linesIn(out.text) > 0 ? count(linesIn(out.text), 'line') : ''
}

export function deedOf(tool: ToolBlock): Deed {
  const name = ownName(tool.name)
  const words = WORDS[name]
  const now = tool.status === 'running'
  const kind = tool.toolKind === 'other' && name === 'run_command' ? 'run' : tool.toolKind
  const verb = words ? words[now ? 1 : 0] : `${now ? 'Using' : 'Used'} ${name.replace(/_/g, ' ') || 'a tool'}`
  const what = name === 'TodoWrite' || name === 'page_check' ? '' : QUOTED.has(name) && tool.summary !== '' ? `“${tool.summary}”` : tool.summary
  const sub = now ? 'now' : tool.status === 'failed' ? 'failed' : tool.status === 'interrupted' ? 'did not finish' : tool.status === 'unloaded' ? 'how it ended is not loaded' : outcome(name, tool)
  return { icon: ICON[kind], verb, what, code: kind === 'run', sub, bad: tool.status === 'failed' }
}
