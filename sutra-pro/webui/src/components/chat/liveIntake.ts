/** liveIntake.ts — the intake of a live chat turn: what a `chat.live` frame means before anything
 *  draws it. Migration of sutra_app/ui/static/js/chat_live_events.js (STR-8; streaming design D201,
 *  D202, D220, D221). No DOM, no network, no store: one input (a frame as received on /api/events),
 *  one output (a list of actions for the live-turn reducer in useLiveChat).
 *
 *  The envelope the server emits is LiveTurn._publish_locked (sutra_app/orchestrator/live_turn.py:151-160):
 *    {v, id, conversation_id, message_id, generation_id, attempt, seq, ts, type, payload, block_id?}
 *  `type` is one of TYPES below; the SSE frame id is 0 (control event), so ordering is by payload `seq`.
 */

export const FRAME_SCHEMA_VERSION = 1
export const LIMITS = {
  delta: 16384,
  text: 200000,
  title: 200,
  short: 500,
  blocks: 500,
  buffered: 2000,
  generations: 8,
} as const

export const FRAME_TYPES = [
  'turn.accepted',
  'turn.connecting',
  'turn.started',
  'attempt.failed',
  'attempt.restart',
  'block.start',
  'block.update',
  'block.delta',
  'block.end',
  'heartbeat',
  'turn.stopping',
  'turn.done',
  'turn.stopped',
  'turn.failed',
] as const
export type LiveType = (typeof FRAME_TYPES)[number]
const TERMINAL = new Set<string>(['turn.done', 'turn.stopped', 'turn.failed'])

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown, max: number): string => (typeof v === 'string' ? (v.length > max ? v.slice(0, max) : v) : '')
const int = (v: unknown): number | null => (Number.isInteger(v) ? (v as number) : null)
const fin = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** The length of a string in code points — the unit of `offset` on the wire (Python counts
 *  characters, not UTF-16 units; a surrogate pair is ONE). */
export function cpLen(text: string): number {
  const s = typeof text === 'string' ? text : ''
  let n = 0
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1)
      if (d >= 0xdc00 && d <= 0xdfff) i += 1
    }
    n += 1
  }
  return n
}

export interface LiveEvent {
  gen: string
  seq: number
  type: string
  known: boolean
  attempt: number
  messageId: number | null
  blockId: string | null
  ts: string
  terminal: boolean
  payload: Record<string, unknown>
}

export interface LiveSnapshotBlock {
  id: string
  type: string
  kind: string
  name: string
  status: string
  text: string
  title: string
  target: string
  isError: boolean
  truncated: boolean
}
export interface LiveSnapshot {
  generationId: string
  messageId: number | null
  clientId: string
  attempt: number
  attemptNo: number
  state: string
  seq: number
  provider: string
  model: string
  streamMode: string
  elapsedMs: number
  idleLimitS: number | null
  blocks: LiveSnapshotBlock[]
  earlier: Array<{ provider: string; reason: string; afterSideEffects: boolean; lines: string[]; blocks: LiveSnapshotBlock[] }>
}

export type IntakeAction =
  | { type: 'event'; ev: LiveEvent }
  | { type: 'gap'; reason: string }
  | { type: 'snapshot'; snap: LiveSnapshot }
  | { type: 'snapshot.none'; lastReplyId: number | null; lastAttemptNo: number | null }
  | { type: 'unsupported'; version: number | null }
  | { type: 'partial'; sid: string; messageId: number | null; delta: string; cumulative: boolean; reset: boolean; done: boolean; who?: string; tool?: string }

const storedOrder = (v: unknown): string[] =>
  Array.isArray(v) ? v.slice(0, LIMITS.blocks * 4).filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 40)) : []

/** The payload of one event type, cut and typed: only the fields the reducer reads are kept. */
function payloadOf(type: string, p: Record<string, unknown>): Record<string, unknown> {
  const o = isObj(p) ? p : {}
  switch (type) {
    case 'turn.accepted':
      return { clientId: str(o.client_id, 64), attemptNo: int(o.attempt_no) ?? 1 }
    case 'turn.connecting':
      return { provider: str(o.provider, 40), model: str(o.model, 100), streamMode: str(o.stream_mode, 20) }
    case 'turn.started':
      return { provider: str(o.provider, 40), model: str(o.model, 100), streamMode: str(o.stream_mode, 20), idleLimitS: fin(o.idle_limit_s) }
    case 'attempt.failed':
      return { provider: str(o.provider, 40), code: str(o.code, 60), reason: str(o.reason, LIMITS.short), action: str(o.action, 40), delayS: fin(o.delay_s), nextProvider: str(o.next_provider, 40) }
    case 'attempt.restart':
      return { attempt: int(o.attempt), provider: str(o.provider, 40), afterSideEffects: o.after_side_effects === true }
    case 'block.start':
      return { blockType: str(o.type, 20), kind: str(o.kind, 20), name: str(o.name, LIMITS.title) }
    case 'block.update':
      return { title: str(o.title, LIMITS.title), target: str(o.target, LIMITS.title) }
    case 'block.delta':
      return { delta: str(o.delta, LIMITS.delta), offset: int(o.offset) }
    case 'block.end':
      return {
        status: ['ok', 'error', 'interrupted'].includes(o.status as string) ? o.status : 'ok',
        isError: o.is_error === true,
        truncated: o.truncated === true,
        text: typeof o.text === 'string' ? str(o.text, LIMITS.text) : null,
      }
    case 'heartbeat':
      return { idleMs: fin(o.idle_ms) ?? 0, idleLimitS: fin(o.idle_limit_s) }
    case 'turn.done':
      return { replyId: int(o.message_id_reply), attemptNo: int(o.attempt_no) ?? 1, storedOrder: storedOrder(o.stored_order), textLen: int(o.text_len), usage: isObj(o.usage) ? o.usage : null, switched: isObj(o.switched) ? o.switched : null }
    case 'turn.stopped':
      return { replyId: int(o.message_id_reply), attemptNo: int(o.attempt_no) ?? 1, storedOrder: storedOrder(o.stored_order), exit: str(o.exit, 40) }
    case 'turn.failed':
      return { replyId: int(o.message_id_reply), attemptNo: int(o.attempt_no) ?? 1, storedOrder: storedOrder(o.stored_order), message: str(o.message, LIMITS.short * 2), code: str(o.code, 60) }
    default:
      return {}
  }
}

/** Validate one frame against a session id. Returns the typed event or a drop reason. */
export function checkFrame(raw: unknown, sid: string): { ev?: LiveEvent; drop?: 'version' | 'oversize' | 'other'; generation?: string } {
  if (!isObj(raw)) return { drop: 'other' }
  if (!Number.isInteger(raw.v)) return { drop: 'other' }
  if (raw.conversation_id !== sid) return { drop: 'other' }
  if ((raw.v as number) > FRAME_SCHEMA_VERSION) return { drop: 'version' }
  if (typeof raw.type !== 'string' || typeof raw.generation_id !== 'string' || raw.generation_id === '') return { drop: 'other' }
  if (!Number.isInteger(raw.seq) || (raw.seq as number) < 1) return { drop: 'other' }
  const p = isObj(raw.payload) ? raw.payload : {}
  if (raw.type === 'block.delta' && typeof p.delta === 'string' && p.delta.length > LIMITS.delta) return { drop: 'oversize', generation: raw.generation_id }
  const known = (FRAME_TYPES as readonly string[]).includes(raw.type)
  return {
    ev: {
      gen: raw.generation_id,
      seq: raw.seq as number,
      type: raw.type,
      known,
      attempt: int(raw.attempt) ?? 1,
      messageId: int(raw.message_id),
      blockId: typeof raw.block_id === 'string' ? (raw.block_id as string).slice(0, 40) : null,
      ts: str(raw.ts, 40),
      terminal: TERMINAL.has(raw.type),
      payload: known ? payloadOf(raw.type, p) : {},
    },
  }
}

export interface LiveIntake {
  push(raw: unknown): IntakeAction[]
  beginSnapshot(): void
  applySnapshot(snap: unknown): IntakeAction[]
  failSnapshot(): void
  reset(): void
  state(): { buffering: boolean; generations: number; buffered: number }
}

/** The intake of ONE chat: per generation it remembers the last seq it let through, per block how
 *  many code points it has seen; it de-dups by (generation, seq) and detects holes (a skipped seq,
 *  a delta whose offset is not the length already shown, or a first frame that is not seq 1) → a gap
 *  action and buffering until applySnapshot. */
export function createLiveIntake(sid: string): LiveIntake {
  const gens = new Map<string, number>()
  const seen = new Map<string, number>()
  let buffer: LiveEvent[] | null = null
  let versionNoted = false

  const remember = (gen: string): void => {
    gens.delete(gen)
    while (gens.size >= LIMITS.generations) {
      const first = gens.keys().next().value
      if (first === undefined) break
      gens.delete(first)
    }
  }
  const key = (ev: LiveEvent): string => `${ev.gen}/${ev.blockId}`
  const forgetBlocks = (gen: string): void => {
    for (const k of Array.from(seen.keys())) if (k.startsWith(`${gen}/`)) seen.delete(k)
  }
  const buffering = (): void => {
    if (buffer === null) buffer = []
  }

  function admit(ev: LiveEvent): { dup?: boolean; gap?: string; ok?: boolean } {
    const last = gens.get(ev.gen)
    if (last === undefined) {
      if (ev.seq !== 1) return { gap: 'first' }
    } else if (ev.seq <= last) {
      return { dup: true }
    } else if (ev.seq !== last + 1) {
      return { gap: 'seq' }
    }
    if (ev.type === 'block.delta' && ev.blockId !== null) {
      const have = seen.get(key(ev)) ?? 0
      const offset = ev.payload.offset as number | null
      if (offset !== null && offset !== have) return { gap: 'offset' }
    }
    return { ok: true }
  }

  function advance(ev: LiveEvent): void {
    remember(ev.gen)
    gens.set(ev.gen, ev.seq)
    if (ev.blockId === null) return
    if (ev.type === 'block.delta') seen.set(key(ev), (seen.get(key(ev)) ?? 0) + cpLen(String(ev.payload.delta ?? '')))
    else if (ev.type === 'block.end' && ev.payload.text !== null && !seen.has(key(ev))) seen.set(key(ev), cpLen(String(ev.payload.text ?? '')))
  }

  function push(raw: unknown): IntakeAction[] {
    const c = checkFrame(raw, sid)
    if (c.drop === 'version') {
      if (versionNoted) return []
      versionNoted = true
      return [{ type: 'unsupported', version: isObj(raw) ? (raw.v as number) : null }]
    }
    if (c.drop === 'oversize') return buffer === null ? (buffering(), [{ type: 'gap', reason: 'oversize' }]) : []
    if (c.drop) return []
    const ev = c.ev as LiveEvent
    if (buffer !== null) {
      if (buffer.length >= LIMITS.buffered) buffer.shift()
      buffer.push(ev)
      return []
    }
    const verdict = admit(ev)
    if (verdict.dup) return []
    if (verdict.gap) {
      buffering()
      buffer!.push(ev)
      return [{ type: 'gap', reason: verdict.gap }]
    }
    advance(ev)
    return [{ type: 'event', ev }]
  }

  function applySnapshot(snap: unknown): IntakeAction[] {
    const held = buffer ?? []
    buffer = null
    if (!isObj(snap)) return []
    if (snap.live === false) {
      const out: IntakeAction[] = []
      held
        .slice()
        .sort((a, b) => a.seq - b.seq)
        .forEach((ev) => {
          const verdict = admit(ev)
          if (verdict.dup || !ev.terminal) return
          advance(ev)
          out.push({ type: 'event', ev })
        })
      out.push({ type: 'snapshot.none', lastReplyId: int(snap.last_reply_id), lastAttemptNo: int(snap.last_attempt_no) })
      return out
    }
    const gen = str(snap.generation_id, 64)
    const seq = int(snap.seq)
    if (gen === '' || seq === null) return []
    const mapBlocks = (arr: unknown): LiveSnapshotBlock[] =>
      (Array.isArray(arr) ? arr.slice(0, LIMITS.blocks) : [])
        .filter(isObj)
        .map((b) => ({
          id: str(b.block_id, 40),
          type: str(b.type, 20),
          kind: str(b.kind, 20),
          name: str(b.name, LIMITS.title),
          status: str(b.status, 20),
          text: str(b.text, LIMITS.text),
          title: str(b.title, LIMITS.title),
          target: str(b.target, LIMITS.title),
          isError: b.is_error === true,
          truncated: b.truncated === true,
        }))
    const blocks = mapBlocks(snap.blocks)
    const earlier = (Array.isArray(snap.earlier) ? snap.earlier.slice(0, 20) : []).filter(isObj).map((e) => ({
      provider: str(e.provider, 40),
      reason: str(e.reason, LIMITS.short),
      afterSideEffects: e.after_side_effects === true,
      lines: (Array.isArray(e.lines) ? e.lines : []).filter((x): x is string => typeof x === 'string').slice(0, 20).map((x) => x.slice(0, LIMITS.title)),
      blocks: mapBlocks(e.blocks),
    }))
    forgetBlocks(gen)
    remember(gen)
    gens.set(gen, seq)
    blocks.forEach((b) => {
      if (b.type === 'text') seen.set(`${gen}/${b.id}`, cpLen(b.text))
    })
    const clean: LiveSnapshot = {
      generationId: gen,
      messageId: int(snap.message_id),
      clientId: str(snap.client_id, 64),
      attempt: int(snap.attempt) ?? 1,
      attemptNo: int(snap.attempt_no) ?? 1,
      state: str(snap.state, 20),
      seq,
      provider: str(snap.provider, 40),
      model: str(snap.model, 100),
      streamMode: str(snap.stream_mode, 20),
      elapsedMs: fin(snap.elapsed_ms) ?? 0,
      idleLimitS: fin(snap.idle_limit_s),
      blocks,
      earlier,
    }
    const out: IntakeAction[] = [{ type: 'snapshot', snap: clean }]
    held
      .filter((ev) => ev.gen === gen)
      .sort((a, b) => a.seq - b.seq)
      .forEach((ev) => {
        if (ev.seq <= (gens.get(gen) ?? 0)) return
        const verdict = admit(ev)
        if (verdict.dup) return
        if (verdict.gap) {
          buffering()
          out.push({ type: 'gap', reason: verdict.gap })
          return
        }
        advance(ev)
        out.push({ type: 'event', ev })
      })
    return out
  }

  return {
    push,
    beginSnapshot: buffering,
    applySnapshot,
    failSnapshot: buffering,
    reset() {
      gens.clear()
      seen.clear()
      buffer = null
      versionNoted = false
    },
    state: () => ({ buffering: buffer !== null, generations: gens.size, buffered: buffer === null ? 0 : buffer.length }),
  }
}

/** A `chat.partial` of this chat (the flag-off direct path) → a partial action, or [] (D221). */
export function fromPartial(raw: unknown, opts: { sid: string; cumulative?: boolean }): IntakeAction[] {
  const d = isObj(raw) && isObj(raw.data) ? raw.data : raw
  if (!isObj(d) || typeof opts.sid !== 'string' || d.session_id !== opts.sid) return []
  const delta = str(d.delta, LIMITS.text)
  const done = d.done === true
  if (delta === '' && d.reset !== true && !done) return []
  // an agent chat's partial also names the agent (`who`) and what it is doing (`tool`, runs.py live_partials): keep both.
  const who = str(d.who, LIMITS.short)
  const tool = str(d.tool, LIMITS.short)
  return [
    {
      type: 'partial',
      sid: opts.sid,
      messageId: int(d.message_id),
      delta,
      cumulative: opts.cumulative === true,
      reset: d.reset === true,
      done,
      ...(who !== '' ? { who } : {}),
      ...(tool !== '' ? { tool } : {}),
    },
  ]
}
