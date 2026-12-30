import type { CallListResult, RawCall, RunRow } from '../../api/rawchat'
import { saidIn } from '../../components/session/readableCall'
import { plainMessage } from '../../lib/addressed'
import { JOB, isJob } from '../../lib/faces'
import type { FaceKind } from '../../lib/faces'
import { runNames } from '../../lib/runNames'
import { money, moneyCell, tokens } from '../../lib/money'
import { clock, date, day, howLong } from '../../lib/when'
import { tag, whose } from '../reports/words'
import { capital, several } from '../../lib/words'
import { modelName } from '../settings/usage/usageWords'
import type { Names } from './useNames'

/** A line of a list has no code marks. */
const asLine = (words: string): string => words.replace(/`/g, '')

/** What a call was about, in one line: what it said, else why it answered so. */
export function headOf(c: Pick<RawCall, 'id' | 'ok' | 'replyPreview' | 'reason'>, names: Names): string {
  if (c.id === null) return c.ok ? 'Not kept word for word' : 'It broke off'
  const words = saidIn(c.replyPreview).trim() || (c.reason ?? '')
  return words ? asLine(plainMessage(words, names.flows)) : c.replyPreview ? 'An answer without words' : 'No answer'
}

/** A workflow, or a part of one that was cut into several: "W-3", "W-3.2". Its builder made the call. */
export const isFlow = (fn: string): boolean => /^W-\d/.test(fn)
export interface Caller {
  name: string
  face?: FaceKind
  /** The number and the name of its workflow. */
  tag: string
  flow: string
  /** A builder's number. */
  no?: number
}
export function callerOf(fn: string, names: Names): Caller {
  if (isFlow(fn)) {
    const no = names.builders.get(fn)
    return { name: no ? `Builder ${no}` : 'Builder', face: 'builder', no, tag: tag(fn), flow: names.flows[fn] ?? '' }
  }
  // after the end a model reads the whole run for what can be learned from it: that is no work of the Reviewer
  if (fn === 'reviewer') return { name: 'The app, after the run', tag: '', flow: '' }
  const job = whose(fn)
  return isJob(job) ? { name: JOB[job], face: job, tag: '', flow: '' } : { name: 'The app', tag: '', flow: '' }
}
/** "Builder 2, W3 Refund rules", as one line of text. */
export const callerText = (c: Caller): string => [c.name, [c.tag, c.flow].filter(Boolean).join(' ')].filter(Boolean).join(', ')

/** "15:35:12" as "15:35". */
export const shortClock = (t: string): string => /^\d\d?:\d\d/.exec(t)?.[0] ?? t

/** The end of a row: which model, how much it read, what it cost. */
export const figures = (c: RawCall): string => [c.model && modelName(c.model), c.tokens?.input != null && tokens(c.tokens.input), c.usd !== null && moneyCell(c.usd)].filter(Boolean).join(' ')
/** The model of the open one and its price. */
export const made = (c: RawCall): string => [c.model && modelName(c.model), c.usd !== null && money(c.usd)].filter(Boolean).join(', ')
/** How much the open one read and wrote, and how long it took. */
export function facts(c: RawCall): string {
  const n = (v: number): string => v.toLocaleString('en-US')
  return [
    c.tokens?.input != null && `${n(c.tokens.input)} tokens read`,
    c.tokens?.output != null && `${n(c.tokens.output)} written`,
    c.seconds !== null && howLong(Math.round(c.seconds)),
  ]
    .filter(Boolean)
    .join(', ')
}

/** The runs in their field: "Today, A page for the bakery". */
export function runOptions(runs: readonly RunRow[]): Array<{ value: string; label: string }> {
  const names = runNames(runs.map((r) => ({ ...r, at: r.when })))
  return runs.map((r) => ({ value: r.id, label: [r.status === 'running' ? 'Now' : capital(names.get(r.id)!.when), names.get(r.id)!.name].filter(Boolean).join(', ') }))
}

/** How many of `all` calls have no words here: "2 of them were not kept word for word". Nothing when all have. */
function lost(unkept: number, all: number): string {
  const who = unkept < all ? `${unkept.toLocaleString('en-US')} of them ${unkept === 1 ? 'was' : 'were'}` : all === 1 ? 'It was' : 'They were'
  return unkept > 0 ? `${who} not kept word for word` : ''
}
/** How many calls the run made, what they cost, and how many of them have no words here. */
export const tally = (a: CallListResult): string =>
  [`${several(a.total, 'call')} in this run${a.usd > 0 ? `, ${money(a.usd)} at API prices` : ''}`, lost(a.unkept, a.total)].filter(Boolean).map((s) => `${s}.`).join(' ')
/** What an agent did in the run: "23 calls, $0.74", and how many of those have no words here. */
export const share = (c: { calls: number; usd: number; unkept: number }): string =>
  [[several(c.calls, 'call'), c.usd > 0 && money(c.usd)].filter(Boolean).join(', '), lost(c.unkept, c.calls)].filter(Boolean).join('. ')

/** When the run began that this one went on from: "23 Dec", or the clock when that was today. */
export const began = (at: string): string => (day(at) === 'today' ? clock(at) : date(at))
