import type { RunDiagnostic, StoppedBy } from '../../api/diagnostics'
import { modelName } from '../../lib/modelNames'
import { money, moneyLimit } from '../../lib/money'
import type { ReportTab } from '../../lib/routes'
import { capital, listed } from '../../lib/words'
import { together, waitedFor } from './lanes'
import { total } from './runModel'
import type { Run } from './runModel'
import { inWords, minutes, tag } from './words'

/** One thing to do better the next time, and where to do it. */
export interface Advice {
  key: string
  title: string
  why: string
  to?: string
  go?: string
  /** Where the record shows it: a view of the report, and what stands open there. */
  proof?: Proof
  /** The money that went into it, where the record says it. */
  usd?: number | null
}
export interface Proof {
  tab: ReportTab
  say: string
  show?: 'faults' | 'largest' | 'models' | 'times'
}
const ENGINE = '/settings?group=engine'
const HEALTH = { to: '/logs?tab=health', go: 'Open Health' }
/** Why the run ended comes first: until that is put right, nothing else helps. */
const ENDED: Record<Exclude<StoppedBy, 'you'>, (d: RunDiagnostic) => Omit<Advice, 'key'>> = {
  budget: (d) => ({ title: 'Give it more money', why: `It had ${d.budget.usd_limit === null ? 'its budget' : moneyLimit(d.budget.usd_limit)} and ended before the work was done.`, to: ENGINE, go: 'Begin with more money' }),
  signed_out: () => ({ title: 'Sign in to the model again', why: 'The model was signed out, so no call could be made any more.', to: '/settings?group=models', go: 'Look at your models' }),
  offline: () => ({ title: 'Look at your connection', why: 'This computer could not reach the model.', ...HEALTH }),
  closed: () => ({ title: 'Leave the app open while it works', why: 'The app was closed before the work was done.' }),
  fault: () => ({ title: 'Look at Health', why: 'It broke off by itself. Health says whether something on this computer is in the way.', ...HEALTH }),
}
const LARGE = 150_000
const LONG_WAIT = 300

const some = (ids: string[]): string => (ids.length > 3 ? `${ids.slice(0, 2).map(tag).join(', ')} and ${ids.length - 2} more` : listed(ids.map(tag)))
/** "$1.20 and 4 min": what a thing took, as far as the record says it. */
const price = (dollars: number | null, seconds: number | null): string => [dollars ? money(dollars) : '', seconds && seconds >= 1 ? minutes(seconds) : ''].filter(Boolean).join(' and ')

export function adviceOf(run: Run): Advice[] {
  const d: RunDiagnostic = run.d
  const out: Advice[] = []
  const end = d.run.stopped_by
  if (end && end !== 'you') out.push({ key: end, ...ENDED[end](d), proof: { tab: 'record', say: 'See its last records' } })
  const waited = d.totals.requester_wait_seconds ?? 0
  if (waited > 60) out.push({ key: 'you', title: 'Say what it asked you in your first words', why: `It waited ${minutes(waited)} for your answer. You can also choose what it may decide by itself.`, to: ENGINE, go: 'Choose it', proof: { tab: 'time', say: 'See when it waited' } })
  const again = run.flows.filter((w) => (w.tries ?? 1) > 1)
  if (again.length) {
    const known = again.flatMap((w) => run.repairs.get(w.id) ?? [])
    const cost = price(total(known.map((r) => r.usd)), total(known.map((r) => r.seconds)))
    out.push({ key: 'again', title: `Say more about ${some(again.map((w) => w.id))}`, why: `${capital(inWords(again.length))} ${again.length === 1 ? 'workflow' : 'workflows'} needed more than one try.${cost ? ` The repairs took ${cost}.` : ''} Tell it what the failed tests found.`, usd: total(known.map((r) => r.usd)), proof: { tab: 'work', say: 'See the tries' } })
  }
  const idle = run.flows.flatMap((w) => {
    const wait = waitedFor(run, w.id)
    return wait && wait.seconds > LONG_WAIT ? [{ id: w.id, ...wait }] : []
  })
  if (idle.length) {
    const alone = together(run).most <= 1
    out.push({ key: 'waits', title: alone ? 'Let two builders work at the same time' : 'Ask for parts that do not need each other', why: `${some(idle.map((w) => w.id))} waited more than 5 minutes before the work could begin.`, ...(alone ? { to: ENGINE, go: 'Choose how many' } : {}), proof: { tab: 'time', say: 'See the waiting', show: 'times' } })
  }
  const other = run.flows.filter((w) => w.off_plan_models.length > 0)
  if (other.length) out.push({ key: 'model', title: 'Look at your models', why: `${some(other.map((w) => w.id))} ran with ${listed([...new Set(other.flatMap((w) => w.off_plan_models.map(modelName)))])}, which was not planned. The planned model was perhaps not there.`, to: '/settings?group=models', go: 'Open Models', usd: total(other.map((w) => w.usd)), proof: { tab: 'work', say: 'See the models', show: 'models' } })
  const cut = d.model_calls.filter((c) => !c.ok)
  // where the end of the run says why its calls broke off, the plan has nothing to do with it
  if (cut.length && (!end || end === 'fault')) out.push({ key: 'cut', title: 'See whether your plan reached a limit', why: `${capital(inWords(cut.length))} ${cut.length === 1 ? 'call' : 'calls'} did not finish${price(null, total(cut.map((c) => c.seconds))) ? `, after ${price(null, total(cut.map((c) => c.seconds)))}` : ''}. The record does not say why; a limit of your plan is one possible cause.`, to: '/settings?group=usage', go: 'Open Usage', usd: total(cut.map((c) => c.usd)), proof: { tab: 'record', say: 'See the calls that broke off', show: 'faults' } })
  const large = d.model_calls.filter((c) => (c.tokens_in ?? 0) > LARGE)
  if (large.length) out.push({ key: 'large', title: 'Give it fewer and smaller files', why: `${capital(inWords(large.length))} ${large.length === 1 ? 'call' : 'calls'} read more than 150,000 tokens${large.length === 1 ? '' : ' each'}${total(large.map((c) => c.usd)) ? `, for ${money(total(large.map((c) => c.usd))!)}${large.length === 1 ? '' : ' together'}` : ''}.`, usd: total(large.map((c) => c.usd)), proof: { tab: 'agents', say: 'See the largest calls', show: 'largest' } })
  const never = run.flows.filter((w) => ['held', 'blocked', 'registered'].includes(w.status ?? ''))
  if (never.length && d.run.status !== 'running') out.push({ key: 'never', title: 'Ask again for what was never begun', why: `${some(never.map((w) => w.id))} ${never.length === 1 ? 'was' : 'were'} planned and never begun.`, proof: { tab: 'work', say: 'See the workflows' } })
  return out
}
