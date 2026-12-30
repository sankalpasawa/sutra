/** The conversation of a session as it is shown: who said what, and under it what they did, a line each. Pure: no React, no fetch. */
import type { CallSessions } from '../../hooks/useCallSessions'
import { money, tokens } from '../../lib/money'
import { clock } from '../../lib/when'
import { count } from '../../screens/reports/words'
import { modelName } from '../../screens/settings/usage/usageWords'
import { fmtDuration } from './format'
import { saidIn } from './readableCall'
import type { ReadableDetail } from './readableCall'
import { ENGINE_CALL_NOT_KEPT, buildConversation } from './sessionModel'
import type { Entry, SessionEvent, SessionTail, ThinkingBlock, ToolBlock, ToolOutput, Turn } from './sessionModel'
import { deedOf } from './deeds'

export type Part =
  | { kind: 'tool'; id: string; tool: ToolBlock }
  | { kind: 'orphan'; id: string; output: ToolOutput; cut: boolean }
  | { kind: 'thinking'; id: string; block: ThinkingBlock }
  /** What an agent was called with: in short, and the texts as they were sent. */
  | { kind: 'given'; id: string; sub: string; details: ReadableDetail[]; texts: ReadonlyArray<{ label: string; text: string }> }
  /** The whole of an answer that is more than words. */
  | { kind: 'answer'; id: string; sub: string; details: ReadableDetail[]; raw: string }
  | { kind: 'note'; id: string; text: string; title?: string }
  /** The steps of a call that are not here yet. */
  | { kind: 'steps'; id: string; session: string; state: 'unread' | 'reading' | 'gone' | 'failed' }

export interface Said {
  id: string
  /** 'app', 'you', 'agent' (whose session it is), or the engine's name of somebody else. */
  who: string
  /** A helper that the agent called in for a part of the work. */
  helper: boolean
  /** Whom it is for, by the engine's name; '' when it does not say. */
  to: string
  at: string | null
  /** The model, the time it took and what it cost, where the record says it. */
  facts: string
  text: string
  /** The words of the app are shown as they were sent, those of an agent with their marks drawn. */
  plain: boolean
  parts: Part[]
}

/** An engine session whose calls all kept no Claude session: the exact record of the steps is missing for the whole of it, not for one call. */
export const noneKept = (turns: readonly Turn[]): boolean => turns.length > 0 && turns.every((t) => t.source === 'engine' && !t.call?.session)

const factsOf = ({ footer: f }: Turn): string =>
  [f.model && modelName(f.model), fmtDuration(f.elapsedMs), f.input !== null && `${tokens(f.input)} tokens read`, f.output !== null && `${tokens(f.output)} written`, f.costUsd !== null && money(f.costUsd)].filter(Boolean).join(', ')

const GIVEN: Record<string, string> = { Charter: 'the Charter', Budget: 'the budget', Workflow: 'its workflow', Findings: 'what the Reviewer found', Lessons: 'lessons from earlier work', Proposal: 'a proposal', Offer: 'an offer', Conflict: 'a disagreement', Dispute: 'a disagreement' }
/** "the Charter, the budget, 18 workflows, 35 messages" */
function givenWords(given: readonly ReadableDetail[]): string {
  const words = given.map((g) => GIVEN[g.label] ?? (/^\d/.test(g.value) ? count(parseInt(g.value, 10), g.label === 'Chat' ? 'message' : 'workflow') : g.label.toLowerCase()))
  return [...new Set(words)].join(', ')
}

const empty = (over: Partial<Said> & Pick<Said, 'id' | 'who'>): Said => ({ helper: false, to: '', at: null, facts: '', text: '', plain: false, parts: [], ...over })

/** What stands in the records of Claude, in their order: words begin a new turn of the talk, and what was done stands under the words before it.
 *  `skip` leaves out words that are said in another way. */
function fromEntries(entries: readonly Entry[], facts: string, skip: (text: string) => boolean): Said[] {
  const out: Said[] = []
  const at = (id: string, ts: string | null, helper: boolean): Said => {
    const last = out[out.length - 1]
    if (last && last.who === 'agent' && last.helper === helper) return last
    const said = empty({ id, who: 'agent', helper, at: ts, facts })
    out.push(said)
    return said
  }
  for (const e of entries) {
    if (e.kind === 'system') at(e.id, null, false).parts.push({ kind: 'note', id: e.id, text: e.text })
    else if (e.kind === 'unreadable') at(e.id, null, false).parts.push({ kind: 'note', id: e.id, text: 'A record could not be read.', title: e.reason || undefined })
    else if (e.kind === 'orphan') at(e.id, null, e.subagent).parts.push({ kind: 'orphan', id: e.id, output: e.output, cut: e.cut })
    else if (e.kind === 'user_text') out.push(empty({ id: e.id, who: e.subagent ? 'agent' : 'app', to: e.subagent ? 'helper' : '', at: e.ts, text: e.text, plain: true }))
    else
      for (const b of e.blocks) {
        if (b.kind === 'text') {
          if (b.text.trim() === '' || skip(b.text)) continue
          // a thought right before the words belongs to them
          const last = out[out.length - 1]
          const thoughts: Part[] = []
          while (last && last.who === 'agent' && last.parts[last.parts.length - 1]?.kind === 'thinking') thoughts.unshift(last.parts.pop()!)
          if (last && last.text === '' && last.parts.length === 0) out.pop()
          out.push(empty({ id: b.id, who: 'agent', helper: e.subagent, at: e.ts, facts, text: b.text, parts: thoughts }))
        } else if (b.kind === 'thinking') at(b.id, e.ts, e.subagent).parts.push({ kind: 'thinking', id: b.id, block: b })
        else if (b.kind === 'tool') at(b.id, e.ts, e.subagent).parts.push({ kind: 'tool', id: b.id, tool: b })
      }
  }
  return out
}

/** A session of Claude itself. `told` is who writes to it: you in a chat, the app when it is an agent of a team. */
function claudeTalk(turns: readonly Turn[], told: 'app' | 'you'): Said[] {
  const out = turns.flatMap((t) => [...(t.user ? [empty({ id: t.id, who: told, at: t.user.ts, text: t.user.text, plain: true })] : []), ...fromEntries(t.entries, factsOf(t), () => false)])
  return withOthers(out, turns)
}
/** The records that are no part of a talk are counted once, at its end: they stand among the raw lines. */
function withOthers(out: Said[], turns: readonly Turn[]): Said[] {
  const n = turns.reduce((sum, t) => sum + t.otherRecords + t.entries.reduce((k, e) => k + (e.kind === 'assistant' ? e.blocks.filter((b) => b.kind === 'other').length : 0), 0), 0)
  if (n > 0) out[out.length - 1]?.parts.push({ kind: 'note', id: 'others', text: `${count(n, 'other record')} ${n === 1 ? 'stands' : 'stand'} in Raw lines.` })
  return out
}

const ms = (ts: string | null | undefined): number => (ts ? Date.parse(ts) : NaN)

export interface TalkInput {
  turns: readonly Turn[]
  told: 'app' | 'you'
  /** The steps of the calls of an engine's agent, as far as they are read. */
  calls: CallSessions
  /** What the running call has answered so far. */
  liveText: string
}

export function talkOf({ turns, told, calls, liveText }: TalkInput): Said[] {
  if (turns.some((t) => t.source === 'claude')) return claudeTalk(turns, told)
  const someKept = !noneKept(turns)
  const upTo = new Map<string, number>() // a second try goes on in the session of the first: each call has the records since the one before it
  /** The steps of one call, from the session that it kept. */
  const steps = (session: string, end: number, tail: SessionTail, facts: string, answer: string): Said[] | null => {
    const s = calls.sessions.get(session)
    if (!s) return null
    const from = upTo.get(session) ?? -Infinity
    const mine = s.events.filter((e: SessionEvent) => !(ms(e.ts) <= from) && !(ms(e.ts) > end))
    const flow = buildConversation(mine, 'claude', tail).flatMap((t) => fromEntries(t.entries, facts, (text) => text.trim() === answer || saidIn(text) !== text))
    if (s.more && from === -Infinity) flow.unshift(empty({ id: `${session}:more`, who: 'agent', parts: [{ kind: 'note', id: `${session}:more`, text: 'The first steps of this call are not shown.' }] }))
    return flow
  }

  const out: Said[] = []
  const seen = new Set<number | null>()
  for (const t of turns) {
    const r = t.readable?.call
    const facts = factsOf(t)
    const ended = t.user?.ts ?? null
    const began = Number.isFinite(ms(ended)) ? new Date(ms(ended) - (t.footer.elapsedMs ?? 0)).toISOString() : null
    seen.add(t.call?.id ?? null)

    // ---- what it was called with
    const texts = [{ label: 'Standing instructions', text: t.systemPrompt ?? '' }, { label: 'Prompt', text: t.user?.text ?? '' }].filter((x) => x.text !== '')
    const given: Part = { kind: 'given', id: `${t.id}:given`, sub: givenWords(r?.given ?? []), details: r?.given ?? [], texts }
    const why = r?.trigger
    const words = !why ? '' : why.kind === 'chat' ? why.text : why.kind === 'task' ? `Make **${why.title || 'this workflow'}**. ${why.text}` : `${why.title}. ${why.text}`
    if (t.user || texts.length)
      out.push(empty({ id: t.id, who: why?.from ?? 'app', at: began, text: words || (r ? '' : (t.user?.text ?? '')), plain: !words, parts: texts.length ? [given] : [] }))

    // ---- what it did and said
    const session = t.call?.session ?? ''
    const end = ms(ended) + 1000 // the clock of a call has no parts of a second
    const rows = fromEntries(t.entries, facts, () => false)
    const answer = t.readable?.rawReply ?? rows.find((s) => s.text !== '')?.text ?? ''
    const flow = session ? steps(session, Number.isFinite(end) ? end : Infinity, 'ended', facts, answer.trim()) : null
    if (session && Number.isFinite(end)) upTo.set(session, end)
    // the row of a call names its tools without what came back: the steps say more, where they are here
    const parts = rows.flatMap((s) => s.parts).filter((p) => !flow || p.kind !== 'tool')
    const messages = r ? r.messages.map((m, i) => empty({ id: `${t.id}:m${i}`, who: 'agent', to: m.to ?? '', at: ended, facts, text: m.text })) : rows.filter((s) => s.text !== '').map((s) => ({ ...s, parts: [] }))
    if (flow) out.push(...flow)
    const first = messages[0] ?? (flow ? flow[flow.length - 1] : undefined) ?? empty({ id: `${t.id}:did`, who: 'agent', at: ended, facts })
    if (!messages.length && !flow?.length) messages.push(first)
    first.parts.push(...parts)
    if (session && !flow) first.parts.push({ kind: 'steps', id: `${t.id}:steps`, session, state: calls.missing.get(session) ?? (calls.reading.has(session) ? 'reading' : 'unread') })
    if (!session && someKept) first.parts.push({ kind: 'note', id: `${t.id}:kept`, text: ENGINE_CALL_NOT_KEPT })
    if (t.readable && r?.parsed) first.parts.push({ kind: 'answer', id: `${t.id}:answer`, sub: (r?.details ?? []).map((d) => d.label.toLowerCase()).join(', '), details: r?.details ?? [], raw: t.readable.rawReply })
    out.push(...messages.filter((m) => m.text !== '' || m.parts.length > 0))
  }

  withOthers(out, turns)

  // ---- the call that goes on. Its row is written when it ends: then it is one of the calls above
  const run = calls.running
  if (run && !seen.has(run.call)) {
    const flow = run.session ? steps(run.session, Infinity, run.live ? 'live' : 'cut', '', '') : null
    if (flow) out.push(...flow)
    const text = saidIn(liveText)
    if (text.trim() !== '' && !flow?.some((s) => s.text.trim() === text.trim())) out.push(empty({ id: `live:${run.call}`, who: 'agent', text }))
  }
  return out
}

/** The talk as plain text, to copy. */
export function talkText(talk: readonly Said[], nameOf: (s: Said) => string): string {
  const line = (p: Part): string => {
    if (p.kind === 'tool') {
      const d = deedOf(p.tool)
      return `- ${[`${d.verb} ${d.what}`.trim(), d.sub].filter(Boolean).join(', ')}`
    }
    return p.kind === 'thinking' ? `- ${p.block.label}` : p.kind === 'note' ? `- ${p.text}` : ''
  }
  return talk.map((s) => [[nameOf(s), clock(s.at)].filter(Boolean).join(', '), s.text.trim(), ...s.parts.map(line)].filter(Boolean).join('\n')).join('\n\n')
}
