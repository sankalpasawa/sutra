import { describe, expect, it } from 'vitest'
import { deedOf } from '../components/session/deeds'
import { buildConversation } from '../components/session/sessionModel'
import type { SessionTail, ToolBlock } from '../components/session/sessionModel'
import { toolResult, toolUse, userPrompt } from '../test/sessionKit'

/** What an agent did, in words: the verb, to what, and what came of it. Each one goes through the records as Claude writes them. */
interface Came {
  text: string
  extra?: Record<string, unknown>
  failed?: boolean
}
const line = (name: string, input: Record<string, unknown>, came: Came | null, tail: SessionTail = 'ended'): string => {
  const events = [userPrompt(0, 'Go'), toolUse(1, 't', name, input), ...(came ? [toolResult(2, 't', came.text, came.extra ?? {}, came.failed)] : [])]
  const tool = buildConversation(events, 'claude', tail)[0].entries.flatMap((e) => (e.kind === 'assistant' ? e.blocks : [])).find((b): b is ToolBlock => b.kind === 'tool')
  const d = deedOf(tool!)
  return [`${d.verb} ${d.what}`.trim(), d.sub].filter(Boolean).join(' | ')
}

describe('a thing that was done, in words', () => {
  it.each<[string, string, Record<string, unknown>, Came, string]>([
    ['a file that was read', 'Read', { file_path: '/work/x/price.ts' }, { text: Array(62).fill('x').join('\n') }, 'Read price.ts | 62 lines'],
    ['an empty file', 'Read', { file_path: '/work/x/price.ts' }, { text: '' }, 'Read price.ts'],
    ['places in files', 'Grep', { pattern: 'cancel' }, { text: 'booking.ts:12:cancel\nbooking.ts:40:cancel' }, 'Looked for “cancel” | 2 places'],
    ['files with a word', 'Grep', { pattern: 'cancel' }, { text: 'Found 4 files\na\nb\nc\nd' }, 'Looked for “cancel” | 4 files'],
    ['a search with no result', 'Glob', { pattern: '*.md' }, { text: 'No files found' }, 'Looked for files named “*.md” | nothing found'],
    ['a new file', 'Write', { file_path: '/work/x/rules.ts', content: 'a\nb\nc\nd\n' }, { text: 'ok' }, 'Wrote rules.ts | 4 lines'],
    ['a change', 'Edit', { file_path: '/work/x/rules.ts', old_string: 'a\nb', new_string: 'a\nc\nd' }, { text: 'ok' }, 'Changed rules.ts | 2 new lines, 1 taken out'],
    ['a command', 'Bash', { command: 'npm test' }, { text: 'ok' }, 'Ran npm test | 1.0 s'],
    ['a command on the page of the project', 'mcp__sutra_page__run_command', { command: 'npm test' }, { text: 'ok' }, 'Ran npm test'],
    ['a try of the page', 'mcp__sutra_page__page_check', { steps: '[]' }, { text: 'ok' }, 'Tried the page out'],
    ['a helper', 'Task', { description: 'check the words', prompt: 'long' }, { text: 'ok' }, 'Gave to a helper: check the words'],
    ['a tool nobody has heard of', 'mcp__mail__send_draft', { subject: 'Hello' }, { text: 'ok' }, 'Used send draft Hello'],
    ['one that failed', 'Bash', { command: 'false' }, { text: 'boom', failed: true }, 'Ran false | failed'],
  ])('%s', (_, name, input, came, words) => {
    expect(line(name, input, came)).toBe(words)
  })

  it.each<[SessionTail, string]>([
    ['live', 'Running npm test | now'],
    ['ended', 'Ran npm test | did not finish'],
    ['cut', 'Ran npm test | how it ended is not loaded'],
  ])('one without an answer, in a session that is %s', (tail, words) => {
    expect(line('Bash', { command: 'npm test' }, null, tail)).toBe(words)
  })
})
