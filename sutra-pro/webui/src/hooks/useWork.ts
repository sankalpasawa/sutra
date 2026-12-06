import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { subscribeEvents } from '../api/events'
import {
  checkTags,
  fetchWorkCount,
  fetchWorkPage,
  fetchWorkSummary,
  fetchWorkTags,
  saveWorkTags,
  STATUS_ORDER,
  summaryErrorWords,
  tagSaveErrorWords,
} from '../api/work'
import type { WorkFilter, WorkItem, WorkSummary, WorkTag } from '../api/work'
import { usePagedList, useRequestSequence, withPaging } from './usePagedList'
import type { PagedList } from './usePagedList'

/** Rows on a page of the list, and the sizes the person may pick (in the address as `size=`). */
export const WORK_PAGE_SIZE = 50
export const WORK_PAGE_SIZES: readonly number[] = [25, 50, 100]
/** The search box writes its words into the address after a short pause; a tag or a state does at once. */
export const SEARCH_MS = 300
/** Events that change the list, and how long a burst of them is gathered before one refresh. */
const REFRESH_ON = new Set(['task.updated', 'project.created', 'project.updated'])
const SETTLE_MS = 1500

/** 'off': the server has no Work routes (SUTRA_WORK_V1 is off, so every path is a 404). */
export type WorkLoad = 'loading' | 'ready' | 'off' | 'error'

export type SummaryState =
  | { status: 'loading' }
  | { status: 'ready'; summary: WorkSummary }
  | { status: 'error'; message: string; retry: boolean }

interface ListState {
  load: WorkLoad
  /** The rows of the page on screen. */
  items: WorkItem[]
  /** Every tag in use (GET /api/work/tags). */
  vocabulary: WorkTag[]
  /** A newer answer is on its way; the list on screen stays until it lands. */
  refreshing: boolean
  /** A refresh failed: what is shown is the last list that loaded. */
  notice: string
}

export interface WorkView extends ListState {
  /** What is typed in the search box (the address follows it after SEARCH_MS). */
  query: string
  /** What the list on screen was asked for: `q`, `tag` and `status` of the address. */
  filter: WorkFilter
  /** Some filter or search words are in use. */
  filtered: boolean
  /** The numbered pages: the page is in the address (`page`), the total is `GET /api/work/count`. */
  pager: PagedList
  summaries: Record<string, SummaryState>
  /** How many items each state holds for the search words and tag in use (the state filter itself left out). Only the states whose count
   *  was read: one that failed, or is still on its way, is absent, never 0. Empty until the state menu is opened. */
  stateCounts: Readonly<Record<string, number>>
  /** The state menu opened: read the count of every state (in parallel, once per search + tag + refresh; a failed one is asked again). */
  readStateCounts: () => void
  setQuery: (text: string) => void
  toggleTag: (tag: string) => void
  setStatus: (status: string) => void
  clearFilters: () => void
  reload: () => void
  /** Replace an item's tags. Resolves to null when saved, else a sentence that says why not. */
  saveTags: (item: WorkItem, typed: string[]) => Promise<string | null>
  /** Ask a project "How did it go?" (once; again only after a failure). */
  loadSummary: (projectId: string) => void
}

const EMPTY: ListState = { load: 'loading', items: [], vocabulary: [], refreshing: false, notice: '' }

const filterKey = (f: WorkFilter): string => `${f.q}\n${f.tag}\n${f.status}`

/** The address with the filters set (empty ones removed) and the page dropped: a filter changes WHICH rows are listed. */
function withFilter(from: URLSearchParams, f: WorkFilter): URLSearchParams {
  const next = new URLSearchParams(from)
  for (const [key, value] of Object.entries(f)) {
    if (value) next.set(key, value)
    else next.delete(key)
  }
  // a filter changes WHICH rows are listed, not how many a page holds: the page size the person chose stays
  const asked = Number(from.get('size'))
  return withPaging(next, undefined, { page: 1, size: WORK_PAGE_SIZES.includes(asked) ? asked : WORK_PAGE_SIZE }, WORK_PAGE_SIZE)
}

/** The Work list: everything Sutra Pro did, with search, tag and status filters, tag editing and "How did it go?".
 *  The filters (`q`, `tag`, `status`) and the page are in the address, so a link or a reload shows the same rows.
 *  Each page is two reads, `GET /api/work?...&limit=50[&offset=]` and `GET /api/work/count?...` (plus the tag list,
 *  refreshed on task/project events); 'loading', then 'ready' (a fresh install is ready with no items), 'off' on a 404,
 *  'error' otherwise: never sample rows. A slower answer to an older page or filter never replaces a newer one. */
export function useWork(): WorkView {
  const [params, setParams] = useSearchParams()
  const filter = useMemo<WorkFilter>(
    () => ({
      q: (params.get('q') ?? '').trim().slice(0, 200),
      tag: (params.get('tag') ?? '').trim(),
      status: (params.get('status') ?? '').trim(),
    }),
    [params],
  )
  const key = filterKey(filter)

  const [query, setQueryText] = useState(filter.q)
  const [tick, setTick] = useState(0)
  const [summaries, setSummaries] = useState<Record<string, SummaryState>>({})
  const [live, setLive] = useState<ListState>(EMPTY)
  // the count is kept with the filters it was made for: another filter has no total yet, so its page is never clamped by an old one
  const [counted, setCounted] = useState<{ key: string; total: number } | null>(null)
  const total = counted && counted.key === key ? counted.total : null
  const pager = usePagedList({ total, defaultSize: WORK_PAGE_SIZE, sizes: WORK_PAGE_SIZES, mode: 'url' })
  const { page, limit } = pager

  // the counts of the state menu, kept with the search + tag + refresh they were read for
  const countKey = `${filter.q}\n${filter.tag}\n${tick}`
  const [stated, setStated] = useState<{ key: string; counts: Record<string, number> } | null>(null)
  const stateCounts = useMemo<Readonly<Record<string, number>>>(() => (stated && stated.key === countKey ? stated.counts : {}), [stated, countKey])
  const countNow = useRef({ key: countKey, filter, have: stateCounts })
  countNow.current = { key: countKey, filter, have: stateCounts }
  const countsOnTheWay = useRef(new Set<string>())

  const { begin } = useRequestSequence()
  const pause = useRef<ReturnType<typeof setTimeout> | null>(null)
  const queryNow = useRef(query)
  queryNow.current = query
  const paramsNow = useRef(params)
  paramsNow.current = params
  const setterNow = useRef(setParams)
  setterNow.current = setParams
  const summariesNow = useRef(summaries)
  summariesNow.current = summaries

  useEffect(
    () => () => {
      if (pause.current) clearTimeout(pause.current)
    },
    [],
  )

  // the address changed under the box (Back, a link, "Clear filters"): the box shows it, unless it already says the same
  useEffect(() => {
    if (filter.q !== queryNow.current.trim().slice(0, 200)) setQueryText(filter.q)
  }, [filter.q])

  // the live list: asked again when the filter, the page or the tick changes
  useEffect(() => {
    const current = begin()
    const question: WorkFilter = { q: filter.q, tag: filter.tag, status: filter.status }
    const asked = filterKey(question)
    setLive((prev) => (prev.load === 'ready' ? { ...prev, refreshing: true } : EMPTY))
    Promise.all([fetchWorkPage(question, page, limit), fetchWorkCount(question)]).then(
      ([items, size]) => {
        if (!current()) return
        setCounted({ key: asked, total: size })
        // the address named a page past the end: the pager clamps now that the count is known, and that asks again
        if (page > Math.max(1, Math.ceil(size / limit))) return
        setLive((prev) => ({ ...prev, load: 'ready', items, refreshing: false, notice: '' }))
      },
      (err: unknown) => {
        if (!current()) return
        if (err instanceof ApiError && err.status === 404) {
          setLive({ ...EMPTY, load: 'off' })
          return
        }
        setLive((prev) =>
          prev.load === 'ready'
            ? { ...prev, refreshing: false, notice: 'Sutra Pro could not refresh the list just now.' }
            : { ...EMPTY, load: 'error' },
        )
      },
    )
  }, [begin, filter.q, filter.tag, filter.status, page, limit, tick])

  // the tags in use: read again when work changes (a tag may have been added or lost)
  useEffect(() => {
    let current = true
    fetchWorkTags().then(
      (vocabulary) => {
        if (current) setLive((prev) => ({ ...prev, vocabulary }))
      },
      () => {}, // the list has its own error; a missing tag bar is not worth a second one
    )
    return () => {
      current = false
    }
  }, [tick])

  // work changes while the page is open: refresh at most once per SETTLE_MS of task/project events
  useEffect(() => {
    let later: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = subscribeEvents(
      (e) => {
        if (!REFRESH_ON.has(e.type) || later) return
        later = setTimeout(() => {
          later = null
          setTick((t) => t + 1)
        }, SETTLE_MS)
      },
      ['task', 'project'],
    )
    return () => {
      if (later) clearTimeout(later)
      unsubscribe()
    }
  }, [])

  /** Put the filters in the address: a new page-1 list. `replace` for the search words so typing does not fill the history. */
  const commit = useCallback((next: Partial<WorkFilter>, replace = false): void => {
    const from = paramsNow.current
    const cur: WorkFilter = { q: from.get('q') ?? '', tag: from.get('tag') ?? '', status: from.get('status') ?? '' }
    setterNow.current(withFilter(from, { ...cur, ...next }), { replace })
  }, [])

  const setQuery = useCallback(
    (text: string) => {
      setQueryText(text)
      if (pause.current) clearTimeout(pause.current)
      pause.current = setTimeout(() => {
        pause.current = null
        commit({ q: text.trim().slice(0, 200) }, true)
      }, SEARCH_MS)
    },
    [commit],
  )

  const toggleTag = useCallback(
    (t: string) => commit({ tag: (paramsNow.current.get('tag') ?? '') === t ? '' : t }),
    [commit],
  )

  const setStatus = useCallback((s: string) => commit({ status: s }), [commit])

  const clearFilters = useCallback(() => {
    if (pause.current) clearTimeout(pause.current)
    pause.current = null
    setQueryText('')
    commit({ q: '', tag: '', status: '' })
  }, [commit])

  const reload = useCallback(() => setTick((t) => t + 1), [])

  const readStateCounts = useCallback((): void => {
    const { key, filter: now, have } = countNow.current
    for (const status of STATUS_ORDER) {
      const flight = `${key}\n${status}`
      if (status in have || countsOnTheWay.current.has(flight)) continue
      countsOnTheWay.current.add(flight)
      fetchWorkCount({ q: now.q, tag: now.tag, status }).then(
        (n) => {
          countsOnTheWay.current.delete(flight)
          setStated((prev) => ({ key, counts: { ...(prev && prev.key === key ? prev.counts : {}), [status]: n } }))
        },
        () => {
          countsOnTheWay.current.delete(flight) // no number is shown; opening the menu again asks again
        },
      )
    }
  }, [])

  const saveTags = useCallback(async (item: WorkItem, typed: string[]): Promise<string | null> => {
    const checked = checkTags(typed)
    if (checked.error) return checked.error
    try {
      const kept = await saveWorkTags(item.kind, item.id, checked.typed)
      setLive((prev) => ({ ...prev, items: prev.items.map((i) => (i.key === item.key ? { ...i, tags: kept } : i)) }))
      setTick((t) => t + 1) // the tag counts and the filtered list follow the new tags
      return null
    } catch (err) {
      return tagSaveErrorWords(err)
    }
  }, [])

  const loadSummary = useCallback((projectId: string) => {
    const now = summariesNow.current[projectId]
    if (now && now.status !== 'error') return
    setSummaries((all) => ({ ...all, [projectId]: { status: 'loading' } }))
    fetchWorkSummary(projectId).then(
      (summary) => setSummaries((all) => ({ ...all, [projectId]: { status: 'ready', summary } })),
      (err: unknown) => setSummaries((all) => ({ ...all, [projectId]: { status: 'error', ...summaryErrorWords(err) } })),
    )
  }, [])

  return {
    ...live,
    query,
    filter,
    filtered: Boolean(query.trim() || filter.tag || filter.status),
    pager,
    summaries,
    stateCounts,
    readStateCounts,
    setQuery,
    toggleTag,
    setStatus,
    clearFilters,
    reload,
    saveTags,
    loadSummary,
  }
}
