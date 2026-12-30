import { CONN_STATE_LABEL } from '../../../api/connectors'
import type { ConnectorDetail } from '../../../api/connectors'
import type { SetupJob, SetupProviderInfo } from '../../../api/cliSetup'
import type { State } from '../../../components/ui/Mark'
import { clock } from '../../../lib/when'

/** One maker of models as the page shows it: what the set-up knows of it, and what the connector knows of it. */
export interface Maker {
  name: 'claude' | 'codex'
  label: string
  installed: boolean
  signedIn: boolean
  /** It can answer now. */
  ready: boolean
  path: string
  setup: SetupProviderInfo | null
  detail: ConnectorDetail | null
}

/** Pure: a part of the plan as percent. A figure that is not there stays not there: it never reads as 0. */
export const percentOf = (used: number | null): number | null => (typeof used === 'number' && Number.isFinite(used) && used >= 0 ? used * 100 : null)

export const SHORT: Record<Maker['name'], string> = { claude: 'Claude', codex: 'Codex' }

/** Pure: the two reads as one list. Either may still be on its way: what is not known yet reads as "not there". */
export function makersOf(setup: SetupProviderInfo[] | null, details: ConnectorDetail[] | null): Maker[] {
  return (['claude', 'codex'] as const).flatMap((name) => {
    const s = setup?.find((p) => p.name === name) ?? null
    const d = details?.find((p) => p.name === name) ?? null
    if (!s && !d) return []
    const installed = d?.installed || s?.installed || false
    const signedIn = d?.signedIn || s?.signedIn || false
    return [{ name, label: s?.label || d?.label || SHORT[name], installed, signedIn, ready: installed && signedIn && (!d || d.state === 'ready' || d.state === 'unknown'), path: s?.path ?? '', setup: s, detail: d }]
  })
}

export function makerState(m: Maker): { mark: State; text: string } {
  if (m.setup?.job?.state === 'running') return { mark: 'live', text: 'You can leave this page. It goes on by itself.' }
  if (!m.installed) return { mark: 'next', text: 'Not on this computer.' }
  if (!m.signedIn) return { mark: 'ask', text: 'It is on this computer and not signed in.' }
  const account = m.detail?.quota?.account ?? ''
  const plan = m.detail?.quota?.planLabel ?? ''
  const who = `Signed in${account ? ` as ${account}` : ''}${plan ? `, ${/plan/i.test(plan) ? plan : `${plan} plan`}` : ''}.`
  if (m.ready) return { mark: 'done', text: who }
  return { mark: 'ask', text: `${m.detail ? CONN_STATE_LABEL[m.detail.state] : 'Limited'}. ${who}` }
}

/** The step a set-up is at, counted from 1: the one that runs or waits, else the one after the last that is done. */
export function stepAt(job: SetupJob): number {
  const now = job.steps.findIndex((s) => s.state === 'running' || s.state === 'waiting')
  if (now >= 0) return now + 1
  return Math.min(job.steps.length, job.steps.filter((s) => s.state === 'done' || s.state === 'skipped').length + 1)
}

/** The one sentence of the page: what is being set up, else who does the work, else what is missing. */
export function modelsHead(makers: Maker[], first: string): { h1: string; sub: string } {
  const running = makers.find((m) => m.setup?.job?.state === 'running')
  const ready = makers.filter((m) => m.ready)
  if (running?.setup?.job) {
    const job = running.setup.job
    const other = ready.find((m) => m !== running)
    return { h1: `Setting up ${running.label}, step ${stepAt(job)} of ${job.steps.length}.`, sub: other ? `${SHORT[other.name]} goes on working while this happens.` : 'You can leave this page. It goes on by itself.' }
  }
  if (ready.length === 0) {
    const limited = makers.find((m) => m.installed && m.signedIn)
    if (limited) return { h1: `${SHORT[limited.name]} cannot answer now.`, sub: 'Work waits until it can, or until a second model is set up.' }
    return { h1: 'No model is ready yet.', sub: 'Set one up, and the teams can begin. One is enough.' }
  }
  const lead = ready.find((m) => m.name === first) ?? ready[0]
  const second = ready.find((m) => m !== lead)
  if (second) return { h1: `${SHORT[lead.name]} and ${SHORT[second.name]} are ready.`, sub: `${SHORT[lead.name]} does the work. ${SHORT[second.name]} steps in when it cannot.` }
  const waiting = makers.find((m) => m !== lead)
  if (waiting && waiting.name === first && waiting.installed) return { h1: `${SHORT[lead.name]} does the work now.`, sub: `${SHORT[waiting.name]} comes first and cannot answer: ${waiting.signedIn ? 'its plan is used up, or it rests for a while' : 'it is not signed in'}.` }
  if (waiting && !waiting.installed) return { h1: `${SHORT[lead.name]} is ready.`, sub: 'It does all the work now. A second model is not set up, and you do not need one.' }
  if (waiting && !waiting.signedIn) return { h1: `${SHORT[lead.name]} is ready.`, sub: `It does all the work now. ${SHORT[waiting.name]} is on this computer and not signed in.` }
  return { h1: `${SHORT[lead.name]} is ready.`, sub: 'It does all the work now.' }
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Pure: when a plan window starts again, in words: "starts again today at 18:00", "starts again on Friday at 09:00". `at` is Unix seconds; '' when it is not known. */
export function againWords(at: number | null, now: Date = new Date()): string {
  if (at === null || !Number.isFinite(at)) return ''
  const d = new Date(at * 1000)
  if (d.getTime() <= now.getTime()) return 'has started again'
  const midnight = (x: Date): number => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())
  const days = Math.round((midnight(d) - midnight(now)) / 86_400_000)
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days < 7 ? `on ${DAYS[d.getDay()]}` : `on ${d.getDate()} ${MONTHS[d.getMonth()]}`
  return `starts again ${day} at ${clock(at)}`
}
