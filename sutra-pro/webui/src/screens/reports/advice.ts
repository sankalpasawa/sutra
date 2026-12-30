import type { RunDiagnostic } from '../../api/diagnostics'
import { modelName } from '../settings/usage/usageWords'
import { together, waitedFor } from './lanes'
import { total } from './runModel'
import type { Run } from './runModel'
import { capital, inWords, listed, minutes, tag, usd } from './words'

/** One thing to do better the next time, and where to do it. */
export interface Advice {
  key: string
  title: string
  why: string
  to?: string
  go?: string
}
const ENGINE = '/settings?group=engine'
const LARGE = 150_000
const LONG_WAIT = 300

const some = (ids: string[]): string => (ids.length > 3 ? `${ids.slice(0, 2).map(tag).join(', ')} and ${ids.length - 2} more` : listed(ids.map(tag)))
/** "$1.20 and 4 min": what a thing took, as far as the record says it. */
const price = (dollars: number | null, seconds: number | null): string => [dollars ? usd(dollars) : '', seconds && seconds >= 1 ? minutes(seconds) : ''].filter(Boolean).join(' and ')

export function adviceOf(run: Run): Advice[] {
  const d: RunDiagnostic = run.d
  const out: Advice[] = []
  const waited = d.totals.requester_wait_seconds ?? 0
  if (waited > 60) out.push({ key: 'you', title: 'Say what it asked you in your first words', why: `It waited ${minutes(waited)} for your answer. You can also choose what it may decide by itself.`, to: ENGINE, go: 'Choose it' })
  const again = run.flows.filter((w) => (w.tries ?? 1) > 1)
  if (again.length) {
    const known = again.flatMap((w) => run.repairs.get(w.id) ?? [])
    const cost = price(total(known.map((r) => r.usd)), total(known.map((r) => r.seconds)))
    out.push({ key: 'again', title: `Say more about ${some(again.map((w) => w.id))}`, why: `${capital(inWords(again.length))} ${again.length === 1 ? 'workflow' : 'workflows'} needed more than one try.${cost ? ` The repairs took ${cost}.` : ''} Tell it what the failed tests found, and it is right at once.` })
  }
  const idle = run.flows.flatMap((w) => {
    const wait = waitedFor(run, w.id)
    return wait && wait.seconds > LONG_WAIT ? [{ id: w.id, ...wait }] : []
  })
  if (idle.length) {
    const alone = together(run).most <= 1
    out.push({ key: 'waits', title: alone ? 'Let two builders work at the same time' : 'Ask for parts that do not need each other', why: `${some(idle.map((w) => w.id))} waited more than 5 minutes before the work could begin.`, ...(alone ? { to: ENGINE, go: 'Choose how many' } : {}) })
  }
  const other = run.flows.filter((w) => w.off_plan_models.length > 0)
  if (other.length) out.push({ key: 'model', title: 'Look at your models', why: `${some(other.map((w) => w.id))} ran with ${listed([...new Set(other.flatMap((w) => w.off_plan_models.map(modelName)))])}, which was not planned. The planned model was perhaps not there.`, to: '/settings?group=models', go: 'Open Models' })
  const cut = d.model_calls.filter((c) => !c.ok)
  if (cut.length) out.push({ key: 'cut', title: 'Look at the limits of your plan', why: `${capital(inWords(cut.length))} ${cut.length === 1 ? 'call' : 'calls'} did not finish.${price(null, total(cut.map((c) => c.seconds))) ? ` They took ${price(null, total(cut.map((c) => c.seconds)))}.` : ''}`, to: '/settings?group=usage', go: 'Open Usage' })
  const large = d.model_calls.filter((c) => (c.tokens_in ?? 0) > LARGE)
  if (large.length) out.push({ key: 'large', title: 'Give it fewer and smaller files', why: `${capital(inWords(large.length))} ${large.length === 1 ? 'call' : 'calls'} read more than 150,000 tokens${large.length === 1 ? '' : ' each'}${total(large.map((c) => c.usd)) ? `, for ${usd(total(large.map((c) => c.usd))!)}${large.length === 1 ? '' : ' together'}` : ''}.` })
  const never = run.flows.filter((w) => ['held', 'blocked', 'registered'].includes(w.status ?? ''))
  if (never.length && d.run.status !== 'running') out.push({ key: 'never', title: 'Ask again for what was never begun', why: `${some(never.map((w) => w.id))} ${never.length === 1 ? 'was' : 'were'} planned and never begun.` })
  return out
}
