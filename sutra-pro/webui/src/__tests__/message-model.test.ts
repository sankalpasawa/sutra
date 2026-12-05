/** messageParts / isBlank / liveParts: the shapes a chat message takes (brief C-MSG, "no empty bubble, ever") and what each
 *  draws. Fixtures are built from the real wire keys (test/fixtures/chatWire.ts) and go through the real mapper, so a mapper
 *  that drops a field is caught here too. */
import { mapChatMessageFull } from '../api/chat'
import type { ChatMessageFull } from '../api/chat'
import { ERROR_TEXT, NO_ANSWER_TEXT, fromStoredBlocks, isBlank, liveParts, messageParts } from '../components/chat/messageModel'
import type { BlockView, MessageLike, Part } from '../components/chat/messageModel'
import type { ChatBlock } from '../api/chat'
import { block, cardMsg, cards, userWire, wire } from '../test/fixtures/chatWire'

const parts = (m: ChatMessageFull, extra: Record<string, unknown> = {}): Part[] => messageParts({ ...mapChatMessageFull(m), ...extra } as MessageLike)
const kinds = (p: Part[]): string => p.map((x) => x.t).join(',')
const textOf = (p: Part[]): string[] => p.flatMap((x) => (x.t === 'text' ? [x.text] : []))

describe('messageParts: what a stored message draws', () => {
  it('1. a user line is one text part', () => {
    const p = parts(userWire({ text: 'Build it' }))
    expect(kinds(p)).toBe('text')
    expect(textOf(p)).toEqual(['Build it'])
  })

  it('2. a user line with files and no words is the file list only: no text part', () => {
    const p = parts(userWire({ text: '', attachments: [{ name: 'brief.pdf' }, { name: 'logo.png' }] }))
    expect(kinds(p)).toBe('files')
    expect(p[0]).toEqual({ t: 'files', names: ['brief.pdf', 'logo.png'] })
    expect(isBlank(p)).toBe(false)
  })

  it('3. a user line still sending or failed is drawn: its state line is content', () => {
    const sending = parts(userWire({ text: '' }), { send: 'pending' })
    expect(sending).toEqual([{ t: 'notice', text: 'Sending…' }])
    const failed = parts(userWire({ text: 'hi' }), { send: 'failed', error: 'Offline' })
    expect(failed[1]).toEqual({ t: 'notice', text: 'Offline', tone: 'bad', retry: true })
  })

  it('4. an agent reply with text only is one text part', () => {
    expect(kinds(parts(wire({ text: 'It is with the Web team.' })))).toBe('text')
  })

  it('5. an ordered reply keeps the order it ran in: text, tools, text', () => {
    const p = parts(
      wire({
        text: 'before after',
        ordered: true,
        blocks: [block('text', 'before'), block('tool_use', 'ls', { kind: 'run', name: 'bash' }), block('tool_result', 'out', { kind: 'run' }), block('text', 'after')],
      }),
    )
    expect(kinds(p)).toBe('text,tools,text')
    expect(textOf(p)).toEqual(['before', 'after'])
    expect((p[1] as Extract<Part, { t: 'tools' }>).blocks).toHaveLength(1)
  })

  it('5b. an ordered reply whose blocks hold no text still says what m.text says', () => {
    const p = parts(wire({ text: 'Done.', ordered: true, blocks: [block('tool_use', 'ls', { kind: 'run' })] }))
    expect(kinds(p)).toBe('tools,text')
  })

  it('6. an older reply (not ordered): its tool calls first, then the text', () => {
    const p = parts(wire({ text: 'The answer', ordered: false, blocks: [block('text', 'The answer'), block('tool_use', 'ls', { kind: 'run' }), block('tool_result', 'out')] }))
    expect(kinds(p)).toBe('tools,text')
    expect(textOf(p)).toEqual(['The answer'])
  })

  it('7. a reply that only thought is one collapsed thinking row', () => {
    expect(kinds(parts(wire({ text: '', blocks: [block('thinking')] })))).toBe('thinking')
  })

  it('8. a reply that only called tools is its tool rows', () => {
    expect(kinds(parts(wire({ text: '', blocks: [block('tool_use', 'ls'), block('tool_result', 'x')] })))).toBe('tools')
  })

  it('9. a card with no text is its card', () => {
    const p = parts(cardMsg(1, cards.done))
    expect(kinds(p)).toBe('card')
    expect(isBlank(p)).toBe(false)
  })

  it('10. a card with text draws the text, then the card', () => {
    expect(kinds(parts(cardMsg(1, cards.task, { text: 'On it.' })))).toBe('text,card')
  })

  it('11. an error reply says what the model said, or "The model could not answer."', () => {
    expect(textOf(parts(wire({ kind: 'error', state: 'error', text: 'Rate limited' })))).toEqual(['Rate limited'])
    expect(textOf(parts(wire({ kind: 'error', state: 'error', text: '' })))).toEqual([ERROR_TEXT])
  })

  it('12. a note and a question are text', () => {
    expect(kinds(parts(wire({ kind: 'note', text: 'Switched to Codex' })))).toBe('text')
    expect(kinds(parts(wire({ kind: 'question', text: 'Which colour?' })))).toBe('text')
  })

  it('13. an empty agent reply is nothing; with state error it says "No answer was stored."', () => {
    const empty = parts(wire({ text: '   ' }))
    expect(empty).toEqual([])
    expect(isBlank(empty)).toBe(true)
    expect(parts(wire({ text: '', state: 'error' }))).toEqual([{ t: 'notice', text: NO_ANSWER_TEXT, tone: 'bad' }])
  })

  it('a card message whose card has no usable type is nothing', () => {
    expect(parts(cardMsg(1, { kind: 'mystery' }))).toEqual([])
    expect(parts(cardMsg(1, null))).toEqual([])
  })

  it('a card of a type this build does not know is still drawn (as a "Card (type)" line)', () => {
    const p = parts(cardMsg(1, { type: 'mystery' }))
    expect(kinds(p)).toBe('card')
  })
})

describe('isBlank: the only gate', () => {
  it('is true for no parts and for parts that hold nothing', () => {
    expect(isBlank([])).toBe(true)
    expect(isBlank([{ t: 'text', text: '  ' }])).toBe(true)
    expect(isBlank([{ t: 'files', names: [] }, { t: 'tools', blocks: [] }])).toBe(true)
  })
  it('is false when any part holds something', () => {
    expect(isBlank([{ t: 'thinking' }])).toBe(false)
    expect(isBlank([{ t: 'text', text: ' ' }, { t: 'notice', text: 'Sending…' }])).toBe(false)
  })
})

describe('liveParts: the turn streaming right now', () => {
  const live = (over: Partial<BlockView>): BlockView => ({ id: 'b', type: 'text', kind: 'other', name: '', title: '', target: '', status: 'open', text: '', isError: false, truncated: false, output: '', ...over })

  it('16-18. a turn with no blocks, or blocks that are all empty text, draws nothing yet', () => {
    expect(isBlank(liveParts([]))).toBe(true)
    expect(isBlank(liveParts([live({ text: '' }), live({ id: 'c', text: '  ' })]))).toBe(true)
  })

  it('keeps the order, groups a run of tools, and marks open thinking', () => {
    const p = liveParts([live({ text: 'a' }), live({ id: 't1', type: 'tool_use', kind: 'run' }), live({ id: 't2', type: 'tool_use', kind: 'read' }), live({ id: 'k', type: 'thinking' })])
    expect(kinds(p)).toBe('text,tools,thinking')
    expect((p[1] as Extract<Part, { t: 'tools' }>).blocks).toHaveLength(2)
    expect(p[2]).toEqual({ t: 'thinking', open: true })
    expect(p[0]).toEqual({ t: 'text', text: 'a', streaming: true })
  })
})

describe('fromStoredBlocks: pairing a tool_use with its result (moved from chat-blocks.test.ts)', () => {
  const tb = (over: Partial<ChatBlock>): ChatBlock => ({ type: 'tool_use', kind: 'read', name: 'read', text: '', ...over })

  it('merges a tool_use and the following tool_result into one block with its status', () => {
    const view = fromStoredBlocks([tb({ type: 'tool_use', kind: 'run', name: 'bash', text: 'ls' }), tb({ type: 'tool_result', kind: 'run', text: 'out', is_error: true })])
    expect(view).toHaveLength(1)
    expect(view[0]).toMatchObject({ type: 'tool_use', name: 'bash', title: 'ls', status: 'error', isError: true, output: 'out' })
  })

  it('marks a tool with no result as interrupted on a failed turn, done otherwise', () => {
    expect(fromStoredBlocks([tb({ type: 'tool_use', kind: 'edit', name: 'edit' })], { failed: true })[0].status).toBe('interrupted')
    expect(fromStoredBlocks([tb({ type: 'tool_use', kind: 'edit', name: 'edit' })], { failed: false })[0].status).toBe('ok')
  })

  it('merges consecutive text blocks', () => {
    const view = fromStoredBlocks([tb({ type: 'text', text: 'a' }), tb({ type: 'text', text: 'b' }), tb({ type: 'tool_use', kind: 'web', name: 'fetch' }), tb({ type: 'tool_result', is_error: false })])
    expect(view.filter((b) => b.type === 'text')).toHaveLength(1)
    expect(view[0].text).toBe('ab')
  })
})
