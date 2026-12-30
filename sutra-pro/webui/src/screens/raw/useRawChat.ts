import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { BOOT } from '../../api/config'
import { PAGE_SIZE, fetchAgentLive, fetchCall, fetchCalls, fetchDepartments, fetchRunList } from '../../api/rawchat'
import type { CallListResult, Department, LiveAgent, RawCall, RawCallFull, RunRow } from '../../api/rawchat'
import { fetchStanding } from '../../api/org'
import { usePagedList, useRequestSequence } from '../../hooks/usePagedList'
import type { PagedList } from '../../hooks/usePagedList'
import { useRead } from '../../hooks/useRead'
import type { Reading } from '../../hooks/useRead'

/** How often a run at work is read again. */
export const POLL_MS = 2000

/** What the address asks for: a team, one of its runs ('' is the newest), one of its agents, and words. */
export interface Asked {
  team: string
  run: string
  fn: string
  q: string
}
/** The open one: a call by its key, or an agent that writes now by its name. */
export type Pick = { call: string } | { live: string } | null

interface ListState {
  key: string
  status: 'loading' | 'ready' | 'failed'
  list: CallListResult | null
  /** The last read failed: what is shown is the one before. */
  stale: boolean
  /** The server knows no such project or run. */
  unknown: boolean
  /** Why the first read failed. */
  error?: unknown
}
const AT_WORK = 'live:'
const pickOf = (raw: string | null): Pick => (!raw ? null : raw.startsWith(AT_WORK) ? { live: raw.slice(AT_WORK.length) } : /^u?\d+$/.test(raw) ? { call: raw } : null)
/** A call whose words were not kept has no record of its own: all that is known of it stands in the list. */
const hasWords = (key: string): boolean => !key.startsWith('u')

/** The teams, the one that worked last first: without a team in the address its calls are shown. The order they were made in serves when nobody can say. */
async function fetchTeams(): Promise<Department[]> {
  const all = await fetchDepartments()
  const known = all.length > 1 ? await fetchStanding().catch(() => null) : null
  const last = (t: Department): string => known?.get(t.id)?.lastAt ?? ''
  return known ? [...all].sort((a, b) => last(b).localeCompare(last(a))) : all
}

export interface RawChat {
  teams: Reading<Department[]>
  runs: Reading<RunRow[]>
  asked: Asked
  /** Another team, run, agent or word: a new list from its first page. */
  ask: (part: Partial<Asked>, replace?: boolean) => void
  list: ListState
  pager: PagedList
  reload: () => void
  writing: LiveAgent[]
  pick: Pick
  /** The address names the open one; else it is the newest call, opened by itself. */
  picked: boolean
  open: (pick: Pick) => void
  call: Reading<RawCallFull | null>
  /** The open one is a call whose words were not kept: its line of the list, or null when this page of the list does not have it. */
  unkept: { row: RawCall | null } | null
  /** The agent's whole session is shown and not the one call. */
  whole: boolean
  setWhole: (on: boolean) => void
}

/** Everything that Raw chat shows, by its address: `team`, `run`, `fn` and `q` say which calls, `page` which part of them, `call` which one is open and
 *  `show=session` that it is the whole session. The links of other pages (`rawRoute`) and a reload lead to the same place. */
export function useRawChat(): RawChat {
  const [params, setParams] = useSearchParams()
  const now = useRef({ params, setParams })
  now.current = { params, setParams }

  const teams = useRead(fetchTeams, 'teams')
  const team = params.get('team') || BOOT.dept || (teams.read.status === 'ready' && teams.read.data[0]?.id) || ''
  const run = params.get('run') ?? ''
  const fn = params.get('fn') ?? ''
  const q = (params.get('q') ?? '').trim()
  const asked = useMemo<Asked>(() => ({ team, run, fn, q }), [team, run, fn, q])
  const runs = useRead(team ? () => fetchRunList(team) : null, team, team)

  const key = team && [team, run, fn, q].join('\n')
  const [had, setHad] = useState<ListState>({ key: '', status: 'loading', list: null, stale: false, unknown: false })
  const list: ListState = had.key === key ? had : { key, status: 'loading', list: null, stale: false, unknown: false }
  const [writing, setWriting] = useState<LiveAgent[]>([])
  const pager = usePagedList({ total: list.list ? list.list.matched : null, defaultSize: PAGE_SIZE, mode: 'url' })
  const { offset, limit } = pager
  const [tick, setTick] = useState(0)
  const { begin } = useRequestSequence()

  useEffect(() => {
    if (!key) return
    const current = begin()
    let timer: ReturnType<typeof setTimeout> | undefined
    let live = false
    const read = (): void => {
      fetchCalls({ dept: team, run, fn, q, offset, limit }).then(
        (answer) => {
          if (!current()) return
          setHad({ key, status: 'ready', list: answer, stale: false, unknown: false })
          live = answer.live
          if (!live) setWriting([])
          else timer = setTimeout(follow, POLL_MS)
        },
        (err: unknown) => {
          if (!current()) return
          const unknown = err instanceof ApiError && err.status === 404
          setHad((was) => (was.key === key && was.list ? { ...was, stale: true } : { key, status: 'failed', list: null, stale: false, unknown, error: err }))
          if (live) timer = setTimeout(follow, POLL_MS) // a run at work is read on after one lost answer
        },
      )
    }
    const follow = (): void => {
      fetchAgentLive(team, run)
        .catch(() => [])
        .then((agents) => {
          if (!current()) return
          setWriting(agents)
          read()
        })
    }
    read()
    return () => clearTimeout(timer)
  }, [begin, key, team, run, fn, q, offset, limit, tick])
  useEffect(() => setWriting([]), [team, run])

  // The newest call of a page opens by itself, and stays the open one while newer ones come in: nothing is taken away from under a reader. One whose
  // words are not kept yet is let go of when they are: it is another line of the list then.
  const named = pickOf(params.get('call'))
  const first = useRef<{ of: string; call: string } | null>(null)
  const rows = list.list?.calls ?? []
  const of = `${key}\n${list.list?.offset ?? 0}`
  if (first.current && (first.current.of !== of || (!hasWords(first.current.call) && !rows.some((c) => c.key === first.current!.call)))) first.current = null
  if (!first.current && rows[0]) first.current = { of, call: rows[0].key }
  const pick: Pick = named ?? (first.current ? { call: first.current.call } : null)
  const callKey = pick && 'call' in pick ? pick.call : null
  const kept = callKey !== null && hasWords(callKey)
  const callOf = [team, run, callKey].join('\n')
  const call = useRead(kept && team ? () => fetchCall(team, run, Number(callKey)) : null, callOf, callOf)
  const unkept = callKey !== null && !kept ? { row: rows.find((c) => c.key === callKey) ?? null } : null

  const write = useCallback((change: (to: URLSearchParams) => void, replace = false): void => {
    const to = new URLSearchParams(now.current.params)
    change(to)
    now.current.setParams(to, { replace })
  }, [])
  const ask = useCallback(
    (part: Partial<Asked>, replace = false): void =>
      write((to) => {
        const next: Asked = { ...asked, ...part }
        // a workflow belongs to one run
        if (part.team !== undefined || (part.run !== undefined && /^W/.test(next.fn))) next.fn = part.fn ?? ''
        if (part.team !== undefined) next.run = part.run ?? ''
        for (const k of ['page', 'call', 'show']) to.delete(k)
        for (const k of ['team', 'run', 'fn', 'q'] as const) {
          if (next[k]) to.set(k, next[k])
          else to.delete(k)
        }
      }, replace),
    [asked, write],
  )
  const open = useCallback(
    (next: Pick): void =>
      write((to) => {
        if (!next) for (const k of ['call', 'show']) to.delete(k)
        else to.set('call', 'call' in next ? next.call : AT_WORK + next.live)
      }),
    [write],
  )
  const whole = params.get('show') === 'session'
  // The open call goes with the page of the list that it stands on. A whole session stays: it is about all the calls of an agent, on any page.
  const turn = (page: number): void =>
    write((to) => {
      if (!whole) to.delete('call')
      if (page > 1) to.set('page', String(page))
      else to.delete('page')
    })
  const setWhole = (on: boolean): void =>
    write((to) => {
      if (callKey !== null) to.set('call', callKey)
      if (on) to.set('show', 'session')
      else to.delete('show')
    }, true)

  return { teams, runs, asked, ask, list, pager: { ...pager, setPage: turn }, reload: useCallback(() => setTick((t) => t + 1), []), writing, pick, picked: named !== null, open, call, unkept, whole, setWhole }
}
