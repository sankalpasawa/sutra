import type { MapWorkflow } from '../../../api/runMap'
import type { TeamState } from '../../../api/teamRun'
import { JOB, faceOf, isJob } from '../../../lib/faces'
import { awaits, tagOf } from '../map/nest'
import type { NestNode } from '../map/nest'
import type { Hand } from '../run/hands'

export const several = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** A length of time inside a sentence: "6 minutes", "2 hours". */
export function lasting(seconds: number): string {
  const m = Math.floor(seconds / 60)
  if (m < 1) return 'less than a minute'
  if (m < 60) return several(m, 'minute')
  const h = Math.floor(m / 60)
  return h < 48 ? several(h, 'hour') : several(Math.floor(h / 24), 'day')
}

export const dollars = (usd: number): string => (usd > 0 && usd < 0.01 ? 'less than one cent' : `$${usd.toFixed(2)}`)

const MODELS: Readonly<Record<string, string>> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' }
/** "claude-opus-5-6" and "high" as a person says them: "Opus 5.6, high effort". A model of another shape keeps its own name. */
export function runsOn(model: string | null | undefined, effort: string | null | undefined): string {
  const m = /^(?:claude-)?([a-z]+)(?:-(\d+)(?:-(\d{1,2}))?)?(?:-\d{6,})?$/.exec(model ?? '')
  const known = MODELS[m?.[1] ?? '']
  const name = known ? [known, [m?.[2], m?.[3]].filter(Boolean).join('.')].filter(Boolean).join(' ') : (model ?? '')
  return [name, effort ? `${effort} effort` : ''].filter(Boolean).join(', ')
}

/** Who a name on the wire is: a job, a builder by number, or '' for nobody we know. */
export function nameOf(key: string, hands: ReadonlyMap<string, Hand>): string {
  if (isJob(key)) return JOB[key]
  const face = faceOf(key.slice(key.indexOf('/') + 1)) // in a project the step stands before the workflow
  if (face === undefined) return ''
  if (face !== 'builder') return JOB[face]
  const no = hands.get(key)?.builder
  return no ? `Builder ${no}` : 'A builder'
}

/** How a workflow stands, in one sentence. `busy`: somebody works on it at this moment, which a failed one
 *  is not always. `faults`: how many of its checks found something, when the record names them; else the count of the map. */
export function standsNow(n: NestNode, hand: Hand | undefined, waitsFor: readonly NestNode[], now: number, busy = false, faults?: number): string {
  const who = hand ? `Builder ${hand.builder}` : 'A builder'
  const failed = faults ?? (n.flow?.checks.run ?? 0) - (n.flow?.checks.passed ?? 0)
  const needs = `${waitsFor.slice(0, 2).map((w) => w.tag).join(' and ')}${waitsFor.length > 2 ? ` and ${waitsFor.length - 2} more` : ''}`
  // nobody began it: the engine gave it up when something that it needs could not be built
  if (n.flow?.status === 'failed' && !['bad', 'done'].includes(n.state) && n.flow.later === '')
    return waitsFor.length === 0 ? 'Not built. What it needs is not built.' : `Not built. It needs ${needs}, which ${waitsFor.length === 1 ? 'is' : 'are'} not built.`
  if (awaits(n)) return sentence(capital(n.says!))
  switch (n.state) {
    case 'live':
      if (faults) return `${who} is fixing ${several(faults, 'fault')} now.`
      return hand ? `${who} has been at it for ${lasting(now - hand.from)}.` : 'A builder is at work on it.'
    case 'done':
      return hand?.to ? `${who} built it in ${lasting(hand.seconds)}.` : 'It is built.'
    case 'bad':
      if (busy) return failed > 0 ? `${who} is fixing ${several(failed, 'fault')} now.` : `${who} is fixing it now.`
      if (failed > 0) return `${several(failed, 'check')} of it failed.`
      return n.flow?.checks.passed ? 'It failed, although the checks that ran had passed.' : 'It did not pass its checks.'
    case 'ask':
      return 'It waits for your answer.'
    case 'stop':
      return 'The work on it was stopped. It can go on from there.'
    case 'off':
      return n.flow?.later ? `${tagOf(n.flow.later)} took its place.` : 'It is not needed any more.'
    default:
      return waitsFor.length === 0 ? 'It has not been started.' : `It waits for ${waitsFor.slice(0, 2).map((w) => `${w.tag} ${w.name}`).join(' and ')}${waitsFor.length > 2 ? ` and ${waitsFor.length - 2} more` : ''}.`
  }
}

/** What a workflow does once it is there: the first thing you asked for that it takes care of, else the first step of how it is made. The plan's own reason
 *  for it says what was missing before, which is wrong from the moment it is built: that stands under "Why it was needed". */
export function doesOf({ covers, method }: Pick<MapWorkflow, 'covers' | 'method'>): string {
  if (covers.length === 0) return sentence(/^.*?[.!?](?=\s)/.exec(method)?.[0] ?? method)
  return `${sentence(covers[0]!)}${covers.length > 1 ? ` It takes care of ${several(covers.length - 1, 'more thing')} you asked for.` : ''}`
}

/** Changes whenever the run moved: a call ended or began, something was said, a workflow or the status changed. What an agent does at this moment is no such step:
 *  that is in the state itself, and it changes every few seconds. */
export const stampOf = (s: TeamState): string => `${s.runId}|${s.total}|${s.calls.length}|${s.status}|${s.versions}|${s.partsDone}|${s.live.map((l) => l.key).join()}`

export const sentence = (text: string): string => (text === '' || /[.!?…]$/.test(text) ? text : `${text}.`)

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)
