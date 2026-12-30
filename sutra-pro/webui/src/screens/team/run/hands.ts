import type { CallRow, ChatRow, LiveAgent, TeamState } from '../../../api/teamRun'
import { beganAt } from '../../../lib/when'
import { flowsIn } from '../map/nest'
import type { Nest, NestNode } from '../map/nest'

/** One workflow as its builder's calls tell it: who had it, from when to when, and what it cost. */
export interface Hand {
  /** Builder 1, 2, 3 ... */
  builder: number
  /** Unix seconds. */
  from: number
  /** When its last call ended; null while it is at work. */
  to: number | null
  /** The time its builder really worked, without the pauses between two calls. */
  seconds: number
  usd: number
  calls: number
}

/** Somebody is at work on the workflow `id` at this moment. */
export const atIt = (hands: ReadonlyMap<string, Hand>, id: string): boolean => hands.get(id)?.to === null

/** The workflows that are being worked on, as their circles say: one whose check failed counts while its builder fixes it. The headline, the foot of the
 *  page and a project of several teams all count these. Between two calls of its builder a workflow is still at work. */
export const atWorkIn = (nest: Nest, hands: ReadonlyMap<string, Hand>): NestNode[] => flowsIn(nest.root).filter((n) => n.state === 'live' || (n.state === 'bad' && atIt(hands, n.id)))

const DAY = 86_400
const secondsOf = (t: string): number | null => {
  const m = /^(\d\d?):(\d\d)(?::(\d\d))?/.exec(t)
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0) : null
}

/** Puts days to the clock times of a run's rows, which come in the order they were written: a clock that goes back by more than an hour is the next day. */
export function dater(runId: string): (t: string) => number | null {
  const start = beganAt(runId)
  let last = start ?? 0
  return (t) => {
    const s = secondsOf(t)
    if (start === null || s === null) return null
    const midnight = new Date(last * 1000).setHours(0, 0, 0, 0) / 1000
    let at = midnight + s
    if (at < last - 3600) at += DAY
    last = Math.max(last, at)
    return at
  }
}

/** The engine writes this line first when a run goes on from an earlier one. */
const GOES_ON = /^Continuing (?:from )?run (j2-[\w-]+)/

/** This run goes on from an earlier one, whose time and money it does not count. */
export const goesOn = (chat: readonly ChatRow[]): boolean => chat.some((m) => m.who === 'system' && GOES_ON.test(m.text))

/** The run that every row of the chat belongs to. A run that goes on from an earlier one takes its chat along: the line that says so names the run that the rows before it belong to. */
export function runsOf(runId: string, chat: readonly ChatRow[]): string[] {
  const before = chat.map((m) => (m.who === 'system' && GOES_ON.exec(m.text)?.[1]) || '')
  const runs = [...before.filter(Boolean), runId]
  let run = runs.shift()!
  return before.map((goes) => (goes ? (run = runs.shift()!) : run))
}

/** The moment of every row of the chat. */
export function momentsOf(runId: string, chat: readonly ChatRow[]): Array<number | null> {
  const of = runsOf(runId, chat)
  let at = dater(of[0] ?? runId)
  return chat.map((m, i) => {
    if (i > 0 && of[i] !== of[i - 1]) at = dater(of[i]!)
    return at(m.t)
  })
}

/** The moment at which each call of the run ended. */
export function endsOf({ runId, calls }: Pick<TeamState, 'runId' | 'calls'>): Array<number | null> {
  const at = dater(runId)
  return calls.map((c) => c.at ?? at(c.t))
}

const isFlow = (key: string): boolean => /^W-/.test(key)

/** Two calls for one workflow with less than this between them are one go at it: its builder waited for a check, and did nothing else. */
export const PAUSE = 600

/** The record names a builder by its workflow only. Builders are alike and each takes one workflow at a time, so they are numbered as they were needed: a
 *  workflow goes to the lowest number that is free when it begins. The same record always gives the same numbers. */
export function handsOf(state: Pick<TeamState, 'runId' | 'calls' | 'live'>): ReadonlyMap<string, Hand> {
  const hands = new Map<string, Hand>()
  const goes: Array<{ flow: string; from: number; to: number }> = []
  const go = (flow: string, from: number, to: number): void => {
    const last = goes.filter((g) => g.flow === flow).pop()
    if (last && from - last.to < PAUSE) last.to = Math.max(last.to, to)
    else goes.push({ flow, from, to })
  }
  const add = (c: CallRow, end: number | null): void => {
    if (!isFlow(c.fn) || end === null) return
    go(c.fn, end - c.seconds, end)
    const had = hands.get(c.fn)
    if (had) Object.assign(had, { from: Math.min(had.from, end - c.seconds), to: Math.max(had.to ?? end, end), seconds: had.seconds + c.seconds, usd: had.usd + c.usd, calls: had.calls + 1 })
    else hands.set(c.fn, { builder: 0, from: end - c.seconds, to: end, seconds: c.seconds, usd: c.usd, calls: 1 })
  }
  endsOf(state).forEach((end, i) => add(state.calls[i]!, end))
  for (const l of state.live.filter((x: LiveAgent) => isFlow(x.key))) {
    go(l.key, l.since, Infinity)
    const had = hands.get(l.key)
    if (had) had.to = null
    else hands.set(l.key, { builder: 0, from: l.since, to: null, seconds: 0, usd: 0, calls: 0 })
  }
  const free: number[] = [] // when each builder is free again
  for (const g of goes.sort((a, b) => a.from - b.from)) {
    let i = free.findIndex((t) => t <= g.from + 1) // a call's length is rounded: a second is no overlap
    if (i < 0) i = free.length
    free[i] = g.to
    ;(hands.get(g.flow) as Hand).builder = i + 1
  }
  return hands
}
