import { createLiveIntake, fromPartial, cpLen, checkFrame } from '../components/chat/liveIntake'
import { applyLiveAction } from '../hooks/useLiveChat'
import type { IntakeAction } from '../components/chat/liveIntake'

const SID = 'cs_x'
const GEN = 'gen-1'
function frame(seq: number, type: string, payload: Record<string, unknown> = {}, over: Record<string, unknown> = {}): unknown {
  return { v: 1, conversation_id: SID, generation_id: GEN, message_id: 5, attempt: 1, seq, ts: '2026-01-01T00:00:00.000Z', type, payload, ...over }
}

describe('checkFrame', () => {
  it('drops a frame for another conversation or a future version', () => {
    expect(checkFrame(frame(1, 'turn.accepted', {}, { conversation_id: 'other' }), SID).drop).toBe('other')
    expect(checkFrame(frame(1, 'turn.accepted', {}, { v: 2 }), SID).drop).toBe('version')
    expect(checkFrame(frame(1, 'turn.started', { provider: 'claude', model: 'opus' }), SID).ev?.type).toBe('turn.started')
  })
})

describe('createLiveIntake — ordering, dedup, gaps and snapshot', () => {
  it('lets seq 1.. through, de-dups, and reports a gap on a skip', () => {
    const intake = createLiveIntake(SID)
    expect(intake.push(frame(1, 'turn.accepted', { attempt_no: 1 }))).toEqual([{ type: 'event', ev: expect.objectContaining({ type: 'turn.accepted', seq: 1 }) }])
    expect(intake.push(frame(2, 'turn.started', { provider: 'claude', model: 'opus' }))[0].type).toBe('event')
    expect(intake.push(frame(2, 'turn.started'))).toEqual([]) // duplicate
    const gap = intake.push(frame(4, 'block.start', { type: 'text' }, { block_id: 'b1' }))
    expect(gap).toEqual([{ type: 'gap', reason: 'seq' }])
    expect(intake.state().buffering).toBe(true)
  })

  it('requires a first frame to be seq 1', () => {
    const intake = createLiveIntake(SID)
    expect(intake.push(frame(3, 'block.delta', { delta: 'hi', offset: 0 }, { block_id: 'b1' }))).toEqual([{ type: 'gap', reason: 'first' }])
  })

  it('seeds from the snapshot and replays only the buffered frames newer than its seq', () => {
    const intake = createLiveIntake(SID)
    intake.push(frame(1, 'turn.accepted'))
    intake.push(frame(4, 'block.start', { type: 'text' }, { block_id: 'b1' })) // gap → buffering
    intake.push(frame(5, 'block.delta', { delta: 'world', offset: 6 }, { block_id: 'b1' })) // continues 'hello ' (6 cp)
    const actions = intake.applySnapshot({
      live: true,
      generation_id: GEN,
      message_id: 5,
      seq: 4,
      state: 'running',
      provider: 'claude',
      model: 'opus',
      blocks: [{ block_id: 'b1', type: 'text', kind: 'other', name: '', status: 'open', text: 'hello ' }],
    })
    expect(actions[0].type).toBe('snapshot')
    // seq 4 is held by the snapshot; seq 5 (the delta) replays
    const replayed = actions.filter((a) => a.type === 'event') as Extract<IntakeAction, { type: 'event' }>[]
    expect(replayed).toHaveLength(1)
    expect(replayed[0].ev.seq).toBe(5)
  })

  it('a {live:false} snapshot clears the turn, surfacing any buffered terminal frame first', () => {
    const intake = createLiveIntake(SID)
    intake.push(frame(1, 'turn.accepted'))
    intake.push(frame(3, 'turn.done', { message_id_reply: 99 })) // gap → buffered, terminal
    const actions = intake.applySnapshot({ live: false, last_reply_id: 99, last_attempt_no: 1 })
    expect(actions.some((a) => a.type === 'event' && a.ev.type === 'turn.done')).toBe(true)
    expect(actions.at(-1)).toEqual({ type: 'snapshot.none', lastReplyId: 99, lastAttemptNo: 1 })
  })
})

describe('fromPartial + cpLen', () => {
  it('maps a chat.partial of this chat only', () => {
    expect(fromPartial({ session_id: SID, message_id: 5, delta: 'hi' }, { sid: SID })).toEqual([
      { type: 'partial', sid: SID, messageId: 5, delta: 'hi', cumulative: false, reset: false, done: false },
    ])
    expect(fromPartial({ session_id: 'other', delta: 'hi' }, { sid: SID })).toEqual([])
    expect(fromPartial({ session_id: SID, delta: '' }, { sid: SID })).toEqual([])
  })
  it('counts code points, not UTF-16 units', () => {
    expect(cpLen('ab')).toBe(2)
    expect(cpLen('a😀')).toBe(2)
  })
})

describe('applyLiveAction — the live-turn reducer', () => {
  const ev = (seq: number, type: string, payload: Record<string, unknown>, blockId?: string): IntakeAction => ({
    type: 'event',
    ev: { gen: GEN, seq, type, known: true, attempt: 1, messageId: 5, blockId: blockId ?? null, ts: '', terminal: ['turn.done', 'turn.stopped', 'turn.failed'].includes(type), payload },
  })

  it('builds blocks from start/delta/end and reaches a terminal state with the reply id', () => {
    let s = applyLiveAction(null, ev(1, 'turn.accepted', { attemptNo: 1 }))
    s = applyLiveAction(s, ev(2, 'turn.started', { provider: 'claude', model: 'opus' }))
    s = applyLiveAction(s, ev(3, 'block.start', { blockType: 'text', kind: 'other', name: '' }, 'b1'))
    s = applyLiveAction(s, ev(4, 'block.delta', { delta: 'Hel' }, 'b1'))
    s = applyLiveAction(s, ev(5, 'block.delta', { delta: 'lo' }, 'b1'))
    expect(s?.state).toBe('running')
    expect(s?.provider).toBe('claude')
    expect(s?.blocks[0]).toMatchObject({ id: 'b1', type: 'text', text: 'Hello', status: 'open' })
    s = applyLiveAction(s, ev(6, 'block.end', { status: 'ok' }, 'b1'))
    expect(s?.blocks[0].status).toBe('ok')
    s = applyLiveAction(s, ev(7, 'turn.done', { replyId: 42 }))
    expect(s?.state).toBe('done')
    expect(s?.replyId).toBe(42)
  })

  it('a snapshot action seeds the whole turn, and snapshot.none clears it', () => {
    const seeded = applyLiveAction(null, {
      type: 'snapshot',
      snap: {
        generationId: GEN,
        messageId: 5,
        clientId: '',
        attempt: 1,
        attemptNo: 1,
        state: 'running',
        seq: 4,
        provider: 'claude',
        model: 'opus',
        streamMode: '',
        elapsedMs: 10,
        idleLimitS: null,
        blocks: [{ id: 'b1', type: 'text', kind: 'other', name: '', status: 'open', text: 'hi', title: '', target: '', isError: false, truncated: false }],
        earlier: [],
      },
    })
    expect(seeded?.blocks[0].text).toBe('hi')
    expect(applyLiveAction(seeded, { type: 'snapshot.none', lastReplyId: 9, lastAttemptNo: 1 })).toBeNull()
  })
})
