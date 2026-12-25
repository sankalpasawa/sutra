import { describe, expect, it } from 'vitest'
import { growText, layouter, plain, sessionLines, terminalText } from '../components/session/terminalText'
import type { TerminalInput } from '../components/session/terminalText'
import type { TranscriptEvent, TranscriptMessage } from '../api/sessionFeed'
import { assistantText, engineCall, event, thinking, toolResult, toolUse, userPrompt } from '../test/sessionKit'

/** D891: what the Terminal tab writes. `bare` drops the view's own colours, so a test reads what a person reads. */
const bare = (s: string): string => s.replace(/\u001b\[\d+m/g, '').replace(/\d\d:\d\d:\d\d /g, '')
const lines = (events: TranscriptEvent[], tail: 'live' | 'ended' | 'cut' = 'ended'): string[] => sessionLines(events, tail).map(bare)
const input = (over: Partial<TerminalInput>): TerminalInput => ({ events: [], messages: [], agent: 'W-3', earlier: false, windowed: false, source: 'engine', tail: 'live', sessions: new Map(), running: null, liveCall: null, liveText: '', ...over })
const HEAD = /^── Call \d+( · \d\d:\d\d)?$/
const kept = (i: number, session: string | null): TranscriptEvent => engineCall(i, 'W-3', { raw: { tools: { cwd: 'out', session, calls: [{ n: 1, name: 'Bash', input: { command: 'ls' }, ok: true }] } } })

describe('nothing an agent wrote is obeyed by the terminal', () => {
  it('takes out colours, cursor moves, screen clears, titles, links and clipboard writes, and keeps the words', () => {
    expect(plain('\u001b[31mred\u001b[0m')).toBe('red')
    expect(plain('a\u001b[2J\u001b[1;1Hb\u009b2Kc')).toBe('abc')
    expect(plain('\u001b]0;title\u0007x\u001b]52;c;ZXZpbA==\u0007y\u001b]8;;http://e.example\u001b\\link\u001b]8;;\u001b\\')).toBe('xylink')
    expect(plain('\u001bPq#0\u001b\\ok\u0007\u0008\u007f')).toBe('ok')
    expect(plain('safe\u202egnp.exe')).toBe('safegnp.exe')
    expect(plain('tab\there\r\nnext')).toBe('tab\there\nnext')
  })

  it('a sequence that never ends does not swallow the lines after it', () => {
    expect(plain('a\u001b]0;never closed\nrm -rf x')).toBe('a\nrm -rf x')
    expect(plain('a\u001bPnever closed\nrm -rf x')).toBe('a\nrm -rf x')
  })

  it('only the view writes escape codes, whatever field the text came in', () => {
    const evil = '\u001b[2Jx\u001b]0;t\u0007'
    const events = [userPrompt(0, evil), toolUse(1, 'a', evil, { command: evil }), toolUse(2, 'b', 'Bash', { command: evil }), toolResult(3, 'b', evil), assistantText(4, evil),
      toolUse(5, 'c', 'Edit', { file_path: evil, old_string: evil, new_string: evil }), event(6, { type: 'system', subtype: evil })]
    const all = terminalText(input({ events, source: 'claude' })) + terminalText(input({ events: [engineCall(1, 'W-3', { raw: { raw: evil } })], liveText: evil, running: { call: 2, session: null, live: true }, liveCall: { call: 2, since: 0, step: 0, text: evil, tool: '', tools: 0 } }))
    expect(all.replace(/\u001b\[(?:0|1|3[1-57]|90)m/g, '')).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/)
  })

  it('a carriage return cannot hide the start of a command, but a progress bar is drawn once', () => {
    expect(lines([toolUse(0, 'a', 'Bash', { command: 'rm -rf x\rls' })], 'live')).toEqual(['$ rm -rf x', '  ls'])
    expect(lines([toolUse(0, 'a', 'Bash', { command: 'get' }), toolResult(1, 'a', '10%\r50%\r100%\ndone')])).toEqual(['$ get', '  100%', '  done'])
  })
})

describe('a session as terminal lines', () => {
  it('commands with their output, a read, an edit with its change, words and thinking, in the order they happened', () => {
    expect(
      lines([
        userPrompt(0, 'Build it'),
        thinking(1, ''),
        toolUse(2, 'a', 'Bash', { command: 'pytest -q' }),
        toolResult(3, 'a', '', { toolUseResult: { stdout: '1 failed', stderr: 'warn' } }, true),
        toolUse(4, 'b', 'Edit', { file_path: '/x/report.md', old_string: 'old', new_string: 'new' }),
        toolResult(5, 'b', 'The file was updated'),
        assistantText(6, 'Fixed.\nAll good.'),
      ]),
    ).toEqual(['> Build it', 'Thought for 4 s', '$ pytest -q', '  1 failed', '  warn', 'Edit report.md  +1 -1', '  - old', '  + new', 'Fixed.', 'All good.'])
  })

  it('results that come later say which command they are of, and one that never came is said only when the session ended', () => {
    const events = [toolUse(0, 'a', 'Bash', { command: 'one' }), toolUse(1, 'b', 'Bash', { command: 'two' }), toolResult(2, 'a', 'A')]
    expect(lines(events, 'live')).toEqual(['$ one', '$ two', '  output of one:', '  A'])
    expect(lines(events, 'ended').at(-1)).toBe('  no result came from two')
  })

  it('a long output keeps its first and last lines and says how many are left out', () => {
    const text = Array.from({ length: 100 }, (_, i) => `l${i}`).join('\n')
    const got = lines([toolUse(0, 'a', 'Bash', { command: 'x' }), toolResult(1, 'a', text)])
    expect(got).toHaveLength(1 + 10 + 1 + 20)
    expect(got.slice(10, 13)).toEqual(['  l9', '  … 70 more lines, see Conversation', '  l80'])
  })

  it('only grows as records come', () => {
    const events = [userPrompt(0, 'Go'), toolUse(1, 'a', 'Bash', { command: 'x' }), toolResult(2, 'a', 'ok'), assistantText(3, 'Done')]
    let before = ''
    for (let n = 1; n <= events.length; n++) {
      const now = terminalText(input({ sessions: new Map([['s', { events: events.slice(0, n), more: false }]]), running: { call: 1, session: 's', live: true } }))
      expect(now.startsWith(before) && now.length > before.length).toBe(true)
      before = now
    }
  })
})

describe('an engine agent: its calls, then the one that runs', () => {
  const S = new Map([['s', { events: [toolUse(0, 'a', 'Bash', { command: 'make' }), toolResult(1, 'a', 'built')], more: false }]])
  const text = (over: Partial<TerminalInput>): string[] => bare(terminalText(input(over))).trimEnd().split('\n').map((l) => (HEAD.test(l) ? l.replace(/ · .*/, '') : l))

  it('a session that a retry continued is drawn once, at its newest call', () => {
    expect(text({ events: [kept(1, 's'), kept(2, 's')], sessions: S })).toEqual(['── Call 2', '$ make', '  built'])
    expect(text({ events: [kept(1, 's')], sessions: S, running: { call: 2, session: 's', live: true } })).toEqual(['── Call 2', '$ make', '  built'])
  })

  it('a finished call reads the same before and after its row is written', () => {
    const gap = terminalText(input({ sessions: S, running: { call: 1, session: 's', live: false } }))
    expect(terminalText(input({ events: [kept(1, 's')], sessions: S }))).toBe(gap)
  })

  it('a call with no session shows its tools and reply, and says the output was not kept', () => {
    expect(text({ events: [kept(3, null)] })).toEqual(['── Call 3', '$ ls', '  The output was not kept', 'reply of call 3'])
    expect(text({ events: [kept(3, 'unread')] })[2]).toBe('  The output is in Conversation')
  })

  it('a running call that keeps no session shows its reply so far; one that does waits for its records', () => {
    const liveCall = { call: 4, since: 0, step: 0, text: 'half a', tool: '', tools: 0 }
    expect(text({ running: { call: 4, session: null, live: true }, liveCall, liveText: 'half a' })).toEqual(['── Call 4', 'half a'])
    expect(text({ running: { call: 4, session: 'new', live: true }, liveCall, liveText: 'half a' })).toEqual(['── Call 4'])
  })
})

describe('who gave an agent its input, and who its reply went to', () => {
  const msg = (id: number, who: string, to: string[], text: string): TranscriptMessage => ({ id, ts: null, who, to, text })
  /** Identity's call `id`, made when the chat had `heard` messages. */
  const made = (id: number, heard: number, raw = `reply ${id}`, session: string | null = null): TranscriptEvent =>
    engineCall(id, 'identity', { raw: { raw, inputs: [['ledger', 'budget 1/2 used'], ['chat', `${heard} messages (1-2 summarised)`]], tools: { cwd: 'x', session, calls: [] } } })
  const text = (over: Partial<TerminalInput>): string[] =>
    bare(terminalText(input({ agent: 'identity', ...over }))).trimEnd().split('\n').map((l) => (HEAD.test(l) ? l.replace(/ · .*/, '') : l))
  const TALK = [
    msg(1, 'user', ['identity'], 'Build a page'),
    msg(2, 'identity', ['user'], '@Requester Which menu?'),
    msg(4, 'user', ['identity'], 'You choose'),
    msg(5, 'identity', ['adaptation'], '@Adaptation the charter is recorded'),
    msg(9, 'audit', ['identity'], '@Identity all pass'),
    msg(10, 'identity', ['user'], '@Requester Done'),
  ]

  it('names a human and an agent apart, puts each input under the call it was for, and each reply after it', () => {
    expect(text({ events: [made(1, 1), made(2, 4), made(7, 9)], messages: TALK })).toEqual([
      '── Call 1', 'IN  HUMAN You → Asha (Identity)', '  Build a page', 'OUT Asha (Identity) → You', '  Which menu?', '',
      '── Call 2', 'IN  HUMAN You → Asha (Identity)', '  You choose', 'OUT Asha (Identity) → Planner (Adaptation)', '  the charter is recorded', '',
      '── Call 7', 'IN  AGENT Nora (Audit) → Asha (Identity)', '  all pass', 'OUT Asha (Identity) → You', '  Done',
    ])
  })

  it('the engine\'s own code is neither a human nor an agent', () => {
    expect(text({ events: [made(1, 1)], messages: [msg(1, 'validator', ['identity'], 'Charter valid')] })[1]).toBe('IN  CODE Validator → Asha (Identity)')
  })

  it('a second call with nothing new says so, and a reply that was sent to no one is still shown', () => {
    expect(text({ events: [made(1, 1), made(2, 1)], messages: TALK.slice(0, 2) })).toEqual([
      '── Call 1', 'IN  HUMAN You → Asha (Identity)', '  Build a page', 'reply 1', '',
      '── Call 2', 'IN  no new message: it goes on from before', 'OUT Asha (Identity) → You', '  Which menu?',
    ])
  })

  it('messages answered without a call stand after the calls, each turn apart', () => {
    const talk = [...TALK.slice(0, 2), msg(3, 'audit', ['identity'], 'ping'), msg(4, 'identity', ['audit'], 'pong')]
    expect(text({ events: [made(1, 1)], messages: talk }).slice(3)).toEqual(['OUT Asha (Identity) → You', '  Which menu?', '', 'IN  AGENT Nora (Audit) → Asha (Identity)', '  ping', 'OUT Asha (Identity) → Nora (Audit)', '  pong'])
  })

  it('a running call shows its input while it works, and its row and reply only add to that', () => {
    const work = [userPrompt(0, 'STATE:\n{"a": 1}\n\nYOUR TURN: go'), toolUse(1, 'a', 'Bash', { command: 'make' }), toolResult(2, 'a', 'built')]
    const sessions = new Map([['s', { events: work, more: false }]])
    const live = text({ events: [made(1, 1)], messages: TALK.slice(0, 3), sessions, running: { call: 2, session: 's', live: true } })
    expect(live.slice(-5)).toEqual(['── Call 2', 'IN  HUMAN You → Asha (Identity)', '  You choose', '$ make', '  built'])
    const after = text({ events: [made(1, 1), made(2, 4, 'x', 's')], messages: TALK.slice(0, 4), sessions, running: { call: 2, session: 's', live: true } })
    expect(after).toEqual([...live, 'OUT Asha (Identity) → Planner (Adaptation)', '  the charter is recorded'])
  })

  it('the record a session ends with reads as words until the message is sent, and is not written twice', () => {
    const answer = '{"say":"@Adaptation the charter is recorded"}'
    const sessions = new Map([['s', { events: [assistantText(0, answer)], more: false }]])
    const events = [made(2, 4, answer, 's')]
    expect(text({ events, messages: TALK.slice(0, 3), sessions }).at(-1)).toBe('the charter is recorded')
    expect(text({ events, messages: TALK.slice(0, 4), sessions }).filter((l) => l.includes('charter'))).toEqual(['  the charter is recorded'])
  })

  it('with earlier calls not loaded, or in an older window, what belongs to calls that are not here is left out', () => {
    expect(text({ events: [made(2, 4)], messages: TALK.slice(0, 4), earlier: true })[0]).toBe('── Call 2')
    expect(text({ events: [made(1, 1)], messages: TALK, windowed: true }).join('\n')).not.toContain('Done')
  })

  it('a message cannot command the terminal', () => {
    const evil = '\u001b[2Jx\u001b]0;t\u0007'
    const all = terminalText(input({ agent: 'identity', messages: [msg(1, evil, [evil, 'identity'], evil), msg(2, 'identity', [evil], evil)], events: [made(1, 1)] }))
    expect(all.replace(/\u001b\[(?:0|1|3[1-57]|90)m/g, '')).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/)
  })
})

describe('the reply so far', () => {
  it('goes on growing past the characters the server keeps', () => {
    const all = Array.from({ length: 1500 }, (_, i) => `w${i} `).join('')
    expect(growText(all.slice(0, 5000), all.slice(2000, 6000))).toBe(all.slice(0, 6000))
    expect(growText('', 'a')).toBe('a')
    expect(growText('abc', 'new')).toBe('new')
  })
})

describe('the lines as they fit the panel', () => {
  const ESC = '\u001b['
  const at = (t: string): string => `${ESC}90m${t}${ESC}0m `
  const lay = (text: string, cols: number): string[] => layouter()(text, cols).replace(/\u001b\[\d+m/g, '').split('\n')

  it('breaks between words, and what goes on stands beside the time, not under it', () => {
    expect(lay(`${at('14:06:32')}I only need to know what menu and opening hours to show\nsecond line\n`, 40)).toEqual([
      '14:06:32 I only need to know what menu',
      '         and opening hours to show',
      '         second line',
      '',
    ])
  })

  it('keeps an output under its command, a line\'s own indent and its tabs, and cuts only a word longer than a line', () => {
    expect(lay('  one two three four five six seven\n', 40)).toEqual(['           one two three four five six', '           seven', ''])
    expect(lay(`  ${ESC}37m    x\ty${ESC}0m\n`, 60)[0]).toBe(`${' '.repeat(15)}x   y`)
    expect(lay(`${'p'.repeat(70)}\n`, 40)).toEqual([' '.repeat(9) + 'p'.repeat(31), ' '.repeat(9) + 'p'.repeat(31), ' '.repeat(9) + 'p'.repeat(8), ''])
  })

  it('a narrow terminal gives the times no column', () => {
    expect(lay(`${at('14:06:32')}one two three four\n`, 20)).toEqual(['14:06:32 one two', '  three four', ''])
  })

  it('no line is wider than the terminal and no word is lost', () => {
    const text = `${at('14:06:32')}${Array.from({ length: 80 }, (_, i) => (i % 9 === 0 ? '日本語' : 'w'.repeat((i % 13) + 1))).join(' ')}\n`
    for (const cols of [12, 40, 52, 120]) {
      const got = lay(text, cols)
      expect(Math.max(...got.map((l) => [...l].reduce((n, c) => n + (c > '\u2e80' ? 2 : 1), 0)))).toBeLessThanOrEqual(cols)
      expect(got.join('').replace(/\s/g, '')).toBe(text.replace(/\u001b\[\d+m/g, '').replace(/\s/g, ''))
    }
  })

  it('a reply that is still being written only grows, and ends as if it had come at once', () => {
    const text = `${at('14:06:32')}${Array.from({ length: 60 }, (_, i) => 'w'.repeat((i % 11) + 1)).join(' ')}\nlast line here\n`
    const one = layouter()
    let before = ''
    for (let n = at('14:06:32').length; n <= text.length; n++) {
      const now = one(text.slice(0, n), 44)
      expect(now.startsWith(before)).toBe(true)
      before = now
    }
    expect(before).toBe(layouter()(text, 44))
  })

  it('the line above a call runs to the edge and has space above it', () => {
    const all = terminalText(input({ events: [kept(1, null), kept(2, null)] }))
    const got = lay(all, 50)
    const heads = got.map((l, i) => ({ l, i })).filter(({ l }) => l.startsWith('── Call'))
    expect(heads.map(({ l }) => l.length)).toEqual([50, 50])
    expect(heads[0].i).toBe(0)
    expect(got[heads[1].i - 1].trim()).toBe('')
    expect(heads[1].l).toMatch(/^── Call 2 · \d\d:\d\d ─+$/)
  })
})

describe('colours', () => {
  it('a passing line is green and a failing one red; other output is quieter, and "0 failed" is no failure', () => {
    const of = (out: string): string => sessionLines([toolUse(0, 'a', 'Bash', { command: 'x' }), toolResult(1, 'a', out)], 'ended')[1]
    expect(of('5 passed in 1s')).toBe('  \u001b[32m5 passed in 1s\u001b[0m')
    expect(of('1 failed, 4 passed')).toContain('\u001b[31m')
    expect(of('5 passed, 0 failed')).toContain('\u001b[32m')
    expect(of('ValueError: no')).toContain('\u001b[31m')
    expect(of('index.html')).toContain('\u001b[37m')
  })
})
