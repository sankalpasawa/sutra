import { money, moneyLimit } from '../../lib/money'
import { clock, day } from '../../lib/when'
import { capital, listed, several } from '../../lib/words'
import { idleBuilders, together } from './lanes'
import { firstTry, openItems, timeOf } from './runModel'
import type { Run } from './runModel'
import { leftOut, missingWords } from './recordRows'
import { inWords, isLive, minutes, tag } from './words'

export interface Head {
  h1: string
  sub?: string
}
/** "31 minutes", "74 min", "3 h 4 min". */
export const longTime = (s: number): string => (s >= 60 && s < 3570 ? several(Math.round(s / 60), 'minute') : minutes(s))

/** "today at 08:05", "12 Dec at 08:05". */
const endedAt = (t: number | string | null): string => (t === null ? '' : `${day(t)} at ${clock(t)}`)
/** The first sentence of what you asked for, when it is short enough for one line. */
function asked(run: Run): string {
  const text = (run.d.run.request ?? '').trim().split('\n')[0]!.replace(/[*`#]+/g, '').trim()
  const first = /^.*?[.?!](?=\s|$)/.exec(text)?.[0] ?? text
  if (!first || first.length > 140 || first.replace(/[.?!]$/, '') === run.d.run.title) return ''
  return /[.?!]$/.test(first) ? first : `${first}.`
}

function ending(run: Run): string {
  const { run: r, totals, budget } = run.d
  const time = run.wall === null ? '' : longTime(run.wall)
  const cost = totals.usd === null ? '' : money(totals.usd)
  const both = [time, cost].filter(Boolean).join(' and ')
  if (r.status === 'waiting_user') return 'It waits for your answer.'
  if (isLive(r.status)) return both ? `It is at work: ${both} so far.` : 'It is at work.'
  if (r.stopped_by === 'budget') return `The budget${budget.usd_limit !== null ? ` of ${moneyLimit(budget.usd_limit)}` : ''} was used up${time ? ` after ${time}` : ''}.`
  const after = both ? ` after ${both}` : ''
  if (r.stopped_by === 'you') return `You stopped it${after}.`
  if (r.stopped_by === 'closed') return `The app was closed${after}.`
  if (r.stopped_by === 'signed_out') return `The model was signed out${after}.`
  if (r.stopped_by === 'offline') return `The connection was lost${after}.`
  if (r.status === 'crashed') return `It broke off${after}.`
  if (r.status === 'done' || r.status === 'done_with_open_items') return both ? `It took ${both}.` : 'It is finished.'
  return `It was stopped${after}.`
}

export function summaryHead(run: Run): Head {
  const { status } = run.d.run
  const first = firstTry(run)
  const again = run.flows.filter((w) => (w.tries ?? 1) > 1).length
  const open = openItems(run.d)
  let second = ''
  if (status === 'done_with_open_items' && open) second = `${capital(inWords(open))} of your ${open === 1 ? 'points is' : 'points are'} still open.`
  else if (status === 'done' || status === 'done_with_open_items') second = again ? `${capital(inWords(again))} ${again === 1 ? 'part' : 'parts'} needed ${again === 1 ? 'a second try' : 'more than one try'}.` : first && first.passed === first.of ? 'Every part passed at the first try.' : ''
  else if (!isLive(status) && run.flows.length) second = `${run.flows.filter((w) => w.status === 'done').length} of ${several(run.flows.length, 'workflow')} ${run.flows.length === 1 ? 'was' : 'were'} built.`
  const verb = status.startsWith('done') ? 'Finished' : 'Ended'
  return { h1: [ending(run), second].filter(Boolean).join(' '), sub: [asked(run), isLive(status) ? `Began ${endedAt(run.from)}.` : `${verb} ${endedAt(run.to)}.`].filter(Boolean).join(' ') }
}

export function workHead(run: Run): Head {
  const built = run.flows.filter((w) => w.status === 'done').length
  const again = run.flows.filter((w) => (w.tries ?? 1) > 1)
  if (run.flows.length === 0 && run.d.run.goes_on_from) return { h1: 'It built no workflow of its own.', sub: 'It went on with those of the run before it.' }
  if (run.flows.length === 0) return { h1: 'No workflow was planned.', sub: 'It ended before there was a plan.' }
  const why = again.length === 0 ? 'What each one took.' : `What each one took, and why ${again.length === 1 ? 'one of them needed another try' : `${inWords(again.length)} of them needed more than one try`}.`
  return { h1: `${several(run.flows.length, 'workflow')} planned, ${built} built.`, sub: why }
}

export function timeHead(run: Run): Head {
  const t = timeOf(run)
  const wall = run.wall ?? 0
  if (run.spans.length === 0 || wall <= 0) return { h1: 'Nothing was timed.', sub: 'The record of this run holds no call with a time.' }
  const idle = idleBuilders(run)
  const most = idle.length > 1 ? idle.reduce((a, b) => (b.seconds > a.seconds ? b : a)) : undefined
  const large = (s: number): boolean => s >= 60 && s >= wall * 0.1
  const alone = t.by.practice + t.by.real
  const runs = t.by.real === 0 ? 'The practice run with your real data' : t.by.practice === 0 ? 'The run with your real data' : 'The program’s own runs'
  if (t.you !== null && large(t.you) && t.you >= (most?.seconds ?? 0)) return { h1: `It waited ${longTime(t.you)} for you.`, sub: `The other ${minutes(wall - t.you)} went into the work itself${alone >= 60 ? `, ${minutes(alone)} of them into the program’s own run` : ''}.` }
  if (large(alone) && alone >= (most?.seconds ?? 0)) return { h1: `${runs} took ${longTime(alone)}.`, sub: `The other ${minutes(wall - alone)} went into the work itself.` }
  if (most && large(most.seconds)) {
    const late = run.flows.filter((w) => w.dependencies.length > 0 && run.builders.get(w.id) === most.no).map((w) => tag(w.id))
    return { h1: `Builder ${most.no} had nothing to do for ${longTime(most.seconds)}.`, sub: late.length && late.length < 5 ? `${listed(late)} could only begin when another workflow was done.` : 'There was no workflow that it could begin.' }
  }
  const kinds: Array<[string, number]> = [['Building', t.by.build], ['Putting things right', t.by.repair], ['Checking', t.by.check], ['Planning', t.by.plan], ['Writing to you', t.by.talk]]
  const [name, s] = kinds.reduce((a, b) => (b[1] > a[1] ? b : a))
  return { h1: `${name} took the most time.`, sub: `${capital(minutes(s))} of ${minutes(wall)}.` }
}

export function agentsHead(run: Run, agents: number): Head {
  if (run.d.model_calls.length === 0) return { h1: 'No agent made a call.', sub: 'It ended before the work began.' }
  const t = together(run)
  const sub = t.most > 1 ? `${capital(inWords(t.most))} builders worked at the same time at most. Two or more did for ${minutes(t.two)} of the ${minutes(t.any)} of building.` : t.any > 0 ? 'The builders worked one after the other.' : undefined
  return { h1: `${several(agents, 'agent')} made ${several(run.d.model_calls.length, 'call')}.`, sub: t.most === 2 ? `Two builders worked at the same time for ${minutes(t.two)} of the ${minutes(t.any)} of building.` : sub }
}

export function recordHead(run: Run, rows: number, oldest = false): Head {
  const out = leftOut(run)
  const rest = out ? ` ${several(out, 'line')} that only ${out === 1 ? 'says' : 'say'} that an agent goes on or rests ${out === 1 ? 'is' : 'are'} left out; ${out === 1 ? 'it is' : 'they are'} in the file you can save.` : ''
  return { h1: `${several(rows, 'record')}. ${missingWords(run.d)}`, sub: `The ${oldest ? 'oldest' : 'newest'} first.${rest}` }
}
