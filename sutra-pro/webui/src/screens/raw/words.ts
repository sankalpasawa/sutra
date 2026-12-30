import type { RawCall, RunRow } from '../../api/rawchat'
import { plainMessage } from '../../lib/addressed'
import { JOB, isJob } from '../../lib/faces'
import type { FaceKind } from '../../lib/faces'
import { day } from '../../lib/when'
import { capital, short, tag, took, usd, whose } from '../reports/words'
import { modelName } from '../settings/usage/usageWords'
import type { Names } from './useNames'

/** The words an answer opens with: the engine's agents answer in JSON whose first field is what they say. The preview may stop in the middle of it. */
const SAID = /^\s*(?:```(?:json)?\s*)?\{\s*"say"\s*:\s*"((?:[^"\\]|\\.)*)/
function saidIn(preview: string): string {
  const said = SAID.exec(preview)?.[1]
  if (said === undefined) return /^\s*[{[`]/.test(preview) ? '' : preview
  try {
    return JSON.parse(`"${said}"`) as string
  } catch {
    return said
  }
}

/** A line of a list has no code marks, and calls a workflow as the rest of the app does: W7. */
const asLine = (words: string): string => words.replace(/`/g, '').replace(/\bW-(?=\d)/g, 'W')

/** What a call was about, in one line: what it said, else why it answered so. */
export function headOf(c: Pick<RawCall, 'replyPreview' | 'reason'>, names: Names): string {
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
  const job = whose(fn)
  return isJob(job) ? { name: JOB[job], face: job, tag: '', flow: '' } : { name: 'The app', tag: '', flow: '' }
}
/** "Builder 2, W3 Refund rules", as one line of text. */
export const callerText = (c: Caller): string => [c.name, [c.tag, c.flow].filter(Boolean).join(' ')].filter(Boolean).join(', ')

/** "15:35:12" as "15:35". */
export const shortClock = (t: string): string => /^\d\d?:\d\d/.exec(t)?.[0] ?? t

/** The end of a row: which model, how much it read, what it cost. */
export const figures = (c: RawCall): string => [c.model && modelName(c.model), c.tokens?.input != null && short(c.tokens.input), c.usd !== null && usd(c.usd)].filter(Boolean).join(' ')
/** The model of the open one and its price. */
export const made = (c: RawCall): string => [c.model && modelName(c.model), c.usd !== null && usd(c.usd)].filter(Boolean).join(', ')
/** How much the open one read and wrote, and how long it took. */
export function facts(c: RawCall): string {
  const n = (v: number): string => v.toLocaleString('en-US')
  return [
    c.tokens?.input != null && `${n(c.tokens.input)} tokens read`,
    c.tokens?.output != null && `${n(c.tokens.output)} written`,
    c.seconds !== null && took(c.seconds),
  ]
    .filter(Boolean)
    .join(', ')
}

/** A run in the list of runs: "Today, A page for the bakery". */
export const runName = (r: RunRow): string => [r.status === 'running' ? 'Now' : capital(day(r.when)), r.title].filter(Boolean).join(', ')
