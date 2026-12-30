import { describe, expect, it } from 'vitest'
import chatEvents from './fixtures/session/chat-claude.events.json'
import engineEvents from './fixtures/session/engine-calls.events.json'
import {
  buildConversation,
  diffOf,
  ENGINE_OUTPUT_NOTE,
  ENGINE_SESSION_NOTE,
  rawLabel,
  toolKind,
  toolSummary,
  usageOf,
  type AssistantEntry,
  type Entry,
  type SessionTail,
  type SessionEvent,
  type ToolBlock,
  type Turn,
} from '../components/session/sessionModel'

const chat = chatEvents as SessionEvent[]
const engine = engineEvents as SessionEvent[]

// fixture layout (chat-claude.events.json): 0 queue-operation, 1-2 resume handshake, 3 prompt, 4-7 one message (msg_a: thinking,
// text, Read, Bash), 8 Bash result, 9 Read result (the opposite order), 10-11 Edit + result, 12 Task, 13 subagent prompt,
// 14 subagent Grep, 15 stop hook, 16 cost-state, 17 attachment, 18 custom-title, 19 unknown kind, 20 reply, 21 second prompt,
// 22-23 one message (msg_e: text, an unknown block type).
const turnsOf = (events: SessionEvent[], tail: SessionTail = 'live'): Turn[] => buildConversation(events, 'claude', tail)
const messages = (t: Turn): AssistantEntry[] => t.entries.filter((e): e is AssistantEntry => e.kind === 'assistant')
const toolsOf = (t: Turn): ToolBlock[] => messages(t).flatMap((m) => m.blocks.filter((b): b is ToolBlock => b.kind === 'tool'))
const tool = (t: Turn, id: string): ToolBlock => {
  const found = toolsOf(t).find((x) => x.toolUseId === id)
  if (!found) throw new Error(`no tool ${id}`)
  return found
}

describe('buildConversation: turns and messages', () => {
  it('opens a turn per user prompt, with the bookkeeping before it in a turn of its own', () => {
    const turns = turnsOf(chat)
    expect(turns.map((t) => t.user?.text ?? null)).toEqual([null, 'Fix the greeting in hello.py', 'Thanks, now add a docstring\nplease'])
  })

  it('merges assistant records of one message.id into one message, and keeps two ids as two', () => {
    const t = turnsOf(chat)[1]
    const ids = messages(t).map((m) => m.messageId)
    expect(ids).toEqual(['msg_a', 'msg_b', 'msg_c', 'msg_s1', 'msg_d'])
    const a = messages(t)[0]
    expect(a.blocks.map((b) => b.kind)).toEqual(['thinking', 'text', 'tool', 'tool'])
  })

  it('treats a string-content user record and a list-content one with text blocks both as prompts', () => {
    const turns = turnsOf(chat)
    expect(turns[1].user).toEqual({ text: 'Fix the greeting in hello.py', ts: '2026-12-05T10:00:01.000Z' })
    expect(turns[2].user?.text).toBe('Thanks, now add a docstring\nplease')
  })

  it('orders by event order, and a turn keeps its id and content when an earlier page is prepended', () => {
    const full = turnsOf(chat)
    const tail = turnsOf(chat.slice(3))
    expect(tail.map((t) => t.id)).toEqual(full.slice(1).map((t) => t.id))
    expect(tail).toEqual(full.slice(1))

    // a clock that runs backwards must not reorder anything
    const mk = (n: number, text: string, ts: string): SessionEvent => ({ off: n * 10, end: n * 10 + 9, kind: 'user', ts, raw: { type: 'user', uuid: `u-x${n}`, timestamp: ts, message: { role: 'user', content: text } } })
    const skew = turnsOf([mk(1, 'first', '2026-12-05T12:00:00Z'), mk(2, 'second', '2026-12-05T09:00:00Z')])
    expect(skew.map((t) => t.user?.text)).toEqual(['first', 'second'])
  })
})

describe('buildConversation: tool calls and results', () => {
  it('pairs a tool_result to its tool_use by tool_use_id, even when results arrive in the other order, and shows is_error', () => {
    const t = turnsOf(chat)[1]
    const read = tool(t, 'toolu_0001')
    const bash = tool(t, 'toolu_0002')
    expect(read.status).toBe('done')
    expect(read.output).toEqual({ text: "print('helo')", stderr: '', isError: false })
    expect(bash.status).toBe('failed')
    expect(bash.output).toEqual({ text: '1 failed', stderr: 'warn: slow', isError: true })
    expect(read.durationMs).toBe(2000)
    expect(bash.durationMs).toBe(5000)
  })

  it('keeps a result whose call is on an earlier page as an orphan card', () => {
    const t = turnsOf(chat.slice(8))[0]
    const orphans = t.entries.filter((e): e is Extract<Entry, { kind: 'orphan' }> => e.kind === 'orphan')
    expect(orphans.map((o) => o.toolUseId)).toEqual(['toolu_0002', 'toolu_0001'])
    expect(orphans[0].output).toEqual({ text: '1 failed', stderr: 'warn: slow', isError: true })
    expect(orphans[1].output.text).toBe("print('helo')")
  })

  it('never keeps the whole-file duplicate a result carries', () => {
    expect(JSON.stringify(turnsOf(chat))).not.toContain('WHOLE FILE DUPLICATE')
  })

  it('marks an interrupted tool', () => {
    const events: SessionEvent[] = [
      { kind: 'assistant', ts: '2026-12-05T10:00:00Z', raw: { type: 'assistant', uuid: 'a1', message: { id: 'm1', content: [{ type: 'tool_use', id: 'toolu_9', name: 'Bash', input: { command: 'sleep 9' } }] } } },
      { kind: 'user', ts: '2026-12-05T10:00:03Z', raw: { type: 'user', uuid: 'a2', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_9', content: 'x' }] }, toolUseResult: { stdout: '', stderr: '', interrupted: true } } },
    ]
    expect(tool(turnsOf(events)[0], 'toolu_9').status).toBe('interrupted')
  })

  describe('a call no result answered: what it is depends on where the session stands', () => {
    const events = chat.slice(3, 8) // the prompt and one message whose Read and Bash have no result among these events
    const ids = ['toolu_0001', 'toolu_0002']
    const statuses = (tail: SessionTail): string[] => ids.map((id) => tool(turnsOf(events, tail)[0], id).status)

    it('is Running while the session is live', () => {
      expect(statuses('live')).toEqual(['running', 'running'])
    })

    it('is Interrupted when the session is not live: no result will come', () => {
      expect(statuses('ended')).toEqual(['interrupted', 'interrupted'])
    })

    it('is Not loaded when the events are an older window that stops short of the end', () => {
      expect(statuses('cut')).toEqual(['unloaded', 'unloaded'])
    })

    it('never changes a call that has its result, whatever the tail', () => {
      for (const tail of ['live', 'ended', 'cut'] as const) {
        const t = turnsOf(chat, tail)[1]
        expect(tool(t, 'toolu_0001').status).toBe('done')
        expect(tool(t, 'toolu_0002').status).toBe('failed')
      }
    })

    it('a call without an id is unanswered too', () => {
      const noId: SessionEvent[] = [
        { kind: 'assistant', raw: { type: 'assistant', uuid: 'a1', message: { id: 'm1', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } } },
      ]
      expect(toolsOf(turnsOf(noId, 'ended')[0])[0].status).toBe('interrupted')
      expect(toolsOf(turnsOf(noId, 'live')[0])[0].status).toBe('running')
    })
  })

  it('marks isSidechain blocks as subagent and nothing else', () => {
    const t = turnsOf(chat)[1]
    const flags = t.entries.map((e) => ('subagent' in e ? `${e.kind}:${e.subagent}` : e.kind))
    expect(flags).toEqual([
      'assistant:false', 'assistant:false', 'assistant:false', 'user_text:true', 'assistant:true', 'system', 'assistant:false',
    ])
  })
})

describe('buildConversation: thinking', () => {
  it('empty text with a duration reads "Thought for 4 s" and cannot be opened; text makes it expandable', () => {
    const thinking = messages(turnsOf(chat)[1])[0].blocks[0]
    expect(thinking).toMatchObject({ kind: 'thinking', label: 'Thought for 4 s', durationMs: 4200, text: '', expandable: false })

    const kept: SessionEvent[] = [
      { kind: 'assistant', raw: { type: 'assistant', uuid: 't1', thinkingDurationMs: 1500, message: { id: 'm1', content: [{ type: 'thinking', thinking: 'Plan: read first.' }] } } },
    ]
    const block = messages(turnsOf(kept)[0])[0].blocks[0]
    expect(block).toMatchObject({ kind: 'thinking', label: 'Thought for 2 s', text: 'Plan: read first.', expandable: true })
  })
})

describe('toolKind, toolSummary', () => {
  it.each([
    ['Bash', { command: 'pytest -q', description: 'x' }, 'pytest -q'],
    ['Read', { file_path: '/work/x/src/hello.py' }, 'hello.py'],
    ['Edit', { file_path: '/work/x/a.py', old_string: 'a', new_string: 'b' }, 'a.py'],
    ['NotebookEdit', { notebook_path: '/work/x/n.ipynb' }, 'n.ipynb'],
    ['Grep', { pattern: 'foo.*bar', path: '/work/x' }, 'foo.*bar'],
    ['WebFetch', { url: 'https://example.test/a', prompt: 'p' }, 'https://example.test/a'],
    ['WebSearch', { query: 'react 18' }, 'react 18'],
    ['Task', { description: 'check style', prompt: 'long' }, 'check style'],
    ['mcp__thing__go', { first: 'alpha', second: 'beta' }, 'alpha'],
    ['mcp__thing__go', { count: 3, flag: true }, ''],
    ['Bash', {}, ''],
  ])('%s %j -> %s', (name, input, want) => {
    expect(toolSummary(name, input)).toBe(want)
  })

  it('classifies the tools into the badge kinds', () => {
    expect(['Read', 'Edit', 'MultiEdit', 'Write', 'Bash', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'Task', 'mcp__x__y'].map(toolKind)).toEqual([
      'read', 'edit', 'edit', 'edit', 'run', 'search', 'search', 'web', 'web', 'other', 'other',
    ])
  })
})

describe('diffOf', () => {
  it('Edit: old lines removed, new lines added, numbered from 1 within each side', () => {
    const d = diffOf({ name: 'Edit', input: { file_path: '/work/x/a.py', old_string: 'one\ntwo\n', new_string: 'uno\ndos\ntres' } })
    expect(d).toEqual({
      file: '/work/x/a.py',
      added: 3,
      removed: 2,
      lines: [
        { kind: 'del', no: 1, text: 'one', hunk: 0 },
        { kind: 'del', no: 2, text: 'two', hunk: 0 },
        { kind: 'add', no: 1, text: 'uno', hunk: 0 },
        { kind: 'add', no: 2, text: 'dos', hunk: 0 },
        { kind: 'add', no: 3, text: 'tres', hunk: 0 },
      ],
    })
  })

  it('MultiEdit: one hunk per edit', () => {
    const d = diffOf({ name: 'MultiEdit', input: { file_path: '/work/x/a.py', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c\nd', new_string: 'e' }] } })
    expect(d?.added).toBe(2)
    expect(d?.removed).toBe(3)
    expect(d?.lines.map((l) => `${l.hunk}${l.kind}${l.no}:${l.text}`)).toEqual(['0del1:a', '0add1:b', '1del1:c', '1del2:d', '1add1:e'])
  })

  it('Write: every line is an addition', () => {
    const d = diffOf({ name: 'Write', input: { file_path: '/work/x/new.py', content: 'x = 1\ny = 2\n' } })
    expect(d).toEqual({
      file: '/work/x/new.py',
      added: 2,
      removed: 0,
      lines: [{ kind: 'add', no: 1, text: 'x = 1', hunk: 0 }, { kind: 'add', no: 2, text: 'y = 2', hunk: 0 }],
    })
  })

  it('has no diff for other tools, and the Edit of the fixture counts 2 added, 1 removed', () => {
    expect(diffOf({ name: 'Bash', input: { command: 'ls' } })).toBeNull()
    expect(diffOf({ name: 'Read', input: { file_path: '/x' } })).toBeNull()
    const edit = tool(turnsOf(chat)[1], 'toolu_0003')
    expect(edit.diff).toMatchObject({ added: 2, removed: 1 })
  })
})

describe('turn footer', () => {
  it('counts the LAST usage of each message.id once, and times first to last record', () => {
    const [, t1, t2] = turnsOf(chat)
    // msg_a repeats its usage on four records, msg_e on two: summing records would double those
    expect(t1.footer).toMatchObject({ input: 370, output: 140, cacheRead: 2500, cacheCreation: 10, elapsedMs: 19000, model: 'claude-x' })
    expect(t2.footer).toMatchObject({ input: 10, output: 5, elapsedMs: 11000 })
  })

  it('reads usage from a record and from its message', () => {
    expect(usageOf({ message: { id: 'm', usage: { input_tokens: 3, output_tokens: 4 } } })).toEqual({ messageId: 'm', input: 3, output: 4, cacheRead: null, cacheCreation: null })
    expect(usageOf({ message: { id: 'm' } })).toBeNull()
    expect(usageOf(null)).toBeNull()
  })

  it('takes cost only from a cost-state record: null before and without one, never 0', () => {
    const [lead, t1, t2] = turnsOf(chat)
    expect([lead.footer.costUsd, t1.footer.costUsd, t2.footer.costUsd]).toEqual([null, 0.4321, 0.4321])
    const noCost = turnsOf(chat.filter((e) => e.kind !== 'cost-state'))
    expect(noCost.map((t) => t.footer.costUsd)).toEqual([null, null, null])
  })
})

describe('hidden and counted records', () => {
  it('hides the resume handshake only', () => {
    const turns = turnsOf(chat)
    expect(JSON.stringify(turns)).not.toContain('Continue from where you left off.')
    expect(JSON.stringify(turns)).not.toContain('No response requested.')
    // any other record flagged isMeta stays visible as the prompt it is
    const other: SessionEvent = { kind: 'user', raw: { type: 'user', uuid: 'meta1', isMeta: true, message: { role: 'user', content: 'Caveat: local command output follows.' } } }
    expect(turnsOf([other])[0].user?.text).toBe('Caveat: local command output follows.')
  })

  it('counts the records it does not draw, unknown kinds included, and an unknown block type is an "other" block', () => {
    const turns = turnsOf(chat)
    expect(turns.map((t) => t.otherRecords)).toEqual([1, 3, 0])
    const last = messages(turns[2])[0]
    expect(last.blocks.map((b) => b.kind)).toEqual(['text', 'other'])
    expect(last.blocks[1]).toMatchObject({ kind: 'other', blockType: 'hologram' })
  })

  it('does not throw on junk and counts it', () => {
    const junk = [{ kind: 'weird', raw: 5 }, { kind: 'assistant', raw: null }, { kind: 'user', raw: { message: { content: 7 } } }, { kind: '', raw: undefined }] as unknown as SessionEvent[]
    expect(() => turnsOf(junk)).not.toThrow()
    expect(turnsOf(junk).reduce((n, t) => n + t.otherRecords, 0)).toBeGreaterThanOrEqual(2)
  })

  it('an unreadable record becomes an entry at its position in both sources and is not counted as "other"', () => {
    const gap: SessionEvent = { kind: 'unreadable', raw: { type: 'unreadable', reason: 'too long' }, off: 300 }
    const claude = turnsOf([
      { kind: 'user', raw: { type: 'user', uuid: 'u1', message: { role: 'user', content: 'hi' } } },
      gap,
      { kind: 'system', raw: { type: 'system', uuid: 's1', subtype: 'stop_hook_summary', hookCount: 1 } },
    ])
    expect(claude).toHaveLength(1)
    expect(claude[0].entries.map((e) => e.kind)).toEqual(['unreadable', 'system'])
    expect(claude[0].entries[0]).toMatchObject({ kind: 'unreadable', reason: 'too long' })
    expect(claude[0].otherRecords).toBe(0)
    // a gap with no reason still draws; an engine feed too
    const engine = buildConversation([{ kind: 'unreadable', raw: { type: 'unreadable' }, off: 0 }], 'engine', 'ended')
    expect(engine[0].entries).toEqual([{ kind: 'unreadable', id: 'x:off0', reason: '' }])
    expect(engine[0].otherRecords).toBe(0)
  })

  it('draws a stop hook as one muted line', () => {
    const sys = turnsOf(chat)[1].entries.find((e) => e.kind === 'system')
    expect(sys).toMatchObject({ kind: 'system', text: 'Stop hook ran (2)' })
  })
})

describe('rawLabel', () => {
  it('names a row by its type and block types or subtype', () => {
    expect(chat.map(rawLabel).slice(0, 8)).toEqual([
      'queue-operation', 'user/text', 'assistant/text', 'user/text', 'assistant/thinking', 'assistant/text', 'assistant/tool_use', 'assistant/tool_use',
    ])
    expect(rawLabel(chat[8])).toBe('user/tool_result')
    expect(rawLabel(chat[15])).toBe('system/stop_hook_summary')
    expect(rawLabel(engine[0])).toBe('call/identity')
  })
})

describe('engine source', () => {
  const turns = buildConversation(engine, 'engine', 'ended')

  it('turns each call into system prompt, prompt, reply and tool cards', () => {
    expect(turns).toHaveLength(2)
    const t = turns[0]
    expect(t.systemPrompt).toBe('You are Asha.')
    expect(t.user?.text).toBe('What does the client want?')
    const m = t.entries[0] as AssistantEntry
    expect(m.blocks[0]).toMatchObject({ kind: 'text', text: 'A landing page.' })
    expect(toolsOf(t).map((b) => `${b.name}|${b.summary}|${b.note}|${b.output}`)).toEqual([
      `Read|brief.md|${ENGINE_OUTPUT_NOTE}|null`,
      `Bash|ls|${ENGINE_OUTPUT_NOTE}|null`,
      `WebFetch|https://example.test|${ENGINE_OUTPUT_NOTE}|null`,
    ])
    expect(t.footer).toEqual({ elapsedMs: 3500, input: 800, output: 120, cacheRead: null, cacheCreation: null, model: 'model-x', provider: 'prov-x', costUsd: 0.0123 })
  })

  it('does not call a tool done when its ok was not logged', () => {
    expect(toolsOf(turns[0]).map((b) => b.status)).toEqual(['done', 'failed', 'unknown'])
  })

  it('names the session of a call that kept one, and draws no cost it was not given', () => {
    expect(turns.map((t) => t.call)).toEqual([{ id: 11, session: '' }, { id: 12, session: '33333333-3333-4333-8333-333333333333' }])
    expect(turns[1].footer.costUsd).toBeNull()
  })

  it('shows "output is not kept" only on a tool of a call with no session; a call that kept one points at its session instead (D549)', () => {
    expect(toolsOf(turns[0]).map((b) => b.note)).toEqual([ENGINE_OUTPUT_NOTE, ENGINE_OUTPUT_NOTE, ENGINE_OUTPUT_NOTE])
    expect(toolsOf(turns[1]).map((b) => b.note)).toEqual([ENGINE_SESSION_NOTE])
    expect(ENGINE_SESSION_NOTE).not.toBe(ENGINE_OUTPUT_NOTE)
  })

  it('the fixture holds the real row shape: `tools.session` is a session id string, or absent', () => {
    const sessions = engine.map((e) => ((e.raw as { tools?: { session?: unknown } }).tools ?? {}).session)
    expect(sessions).toEqual([undefined, '33333333-3333-4333-8333-333333333333'])
    expect(sessions.every((s) => s === undefined || typeof s === 'string')).toBe(true)
  })

  it('a session that is not an id string (null, empty, an object no backend row holds) is no session, and the note stays', () => {
    const row = (session: unknown): Turn => {
      const ev = JSON.parse(JSON.stringify(engine[1])) as SessionEvent
      ;(ev.raw as { tools: { session: unknown } }).tools.session = session
      return buildConversation([ev], 'engine', 'ended')[0]
    }
    for (const s of [null, '', { id: 's-0002' }]) {
      const t = row(s)
      expect(t.call?.session).toBe('')
      expect(toolsOf(t).map((b) => b.note)).toEqual([ENGINE_OUTPUT_NOTE])
    }
  })

  it('counts a non-call event instead of drawing it', () => {
    const t = buildConversation([...engine, { kind: 'note', raw: {} }], 'engine', 'ended')
    expect(t[1].otherRecords).toBe(1)
  })
})
