import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { LIVE } from '../api/config'
import { subscribeEvents } from '../api/events'
import {
  checkTags,
  fetchWork,
  fetchWorkSummary,
  fetchWorkTags,
  mergeStatuses,
  saveWorkTags,
  summaryErrorWords,
  tagSaveErrorWords,
} from '../api/work'
import type { WorkFilter, WorkItem, WorkSummary, WorkTag } from '../api/work'
import { mockWorkItems, mockWorkList, mockWorkSummary } from '../data/workMock'

/** Rows shown at first and added by "Show more"; the list stops growing at WORK_MOST (the old page's cap,
 *  sutra_app/ui/static/js/work_page.js:13-14). Past it, words or a tag find older work. */
export const WORK_PAGE = 50
export const WORK_MOST = 800
/** The search box asks after a short pause; a tag or a status asks at once (work_page.js:12). */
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
  items: WorkItem[]
  /** More items match than are shown. */
  more: boolean
  /** Every tag in use (GET /api/work/tags). */
  vocabulary: WorkTag[]
  /** The raw statuses seen so far, in the filter's order. */
  statuses: string[]
  /** A newer answer is on its way; the list on screen stays until it lands. */
  refreshing: boolean
  /** A refresh failed: what is shown is the last list that loaded. */
  notice: string
}

export interface WorkView extends ListState {
  /** What is typed in the search box (the list follows it after SEARCH_MS). */
  query: string
  /** What the list on screen was asked for. */
  filter: WorkFilter
  /** Some filter or search words are in use. */
  filtered: boolean
  /** How many rows the list asks for. */
  shown: number
  /** More match, but the list is at WORK_MOST. */
  capped: boolean
  summaries: Record<string, SummaryState>
  setQuery: (text: string) => void
  toggleTag: (tag: string) => void
  setStatus: (status: string) => void
  clearFilters: () => void
  showMore: () => void
  reload: () => void
  /** Replace an item's tags. Resolves to null when saved, else a sentence that says why not. */
  saveTags: (item: WorkItem, typed: string[]) => Promise<string | null>
  /** Ask a project "How did it go?" (once; again only after a failure). */
  loadSummary: (projectId: string) => void
}

const EMPTY: ListState = { load: 'loading', items: [], more: false, vocabulary: [], statuses: [], refreshing: false, notice: '' }

/** The Work list: everything Sutra Pro did, with search, tag and status filters, tag editing and "How did it go?".
 *  Served app: GET /api/work + /api/work/tags (refreshed on task/project events), PUT .../tags, GET .../summary;
 *  'loading', then 'ready' (a fresh install is ready with no items), 'off' on a 404, 'error' otherwise: never sample
 *  rows. Vite dev / tests: the sample rows, synchronously, filtered and tagged in memory. */
export function useWork(): WorkView {
  const [query, setQueryText] = useState('')
  const [asked, setAsked] = useState('') // the search words the list was asked with, after the pause
  const [tag, setTag] = useState('')
  const [status, setStatusValue] = useState('')
  const [shown, setShown] = useState(WORK_PAGE)
  const [tick, setTick] = useState(0)
  const [summaries, setSummaries] = useState<Record<string, SummaryState>>({})
  const [live, setLive] = useState<ListState>(EMPTY)
  const [sample, setSample] = useState<WorkItem[]>(() => (LIVE ? [] : mockWorkItems()))

  const pause = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sequence = useRef(0)
  const alive = useRef(true)
  const summariesNow = useRef(summaries)
  summariesNow.current = summaries

  // without a backend there is no round trip to spare, so the sample list follows the box at once
  const words = LIVE ? asked : query.trim()
  const filter = useMemo<WorkFilter>(() => ({ q: words, tag, status }), [words, tag, status])
  const sampleList = useMemo(() => (LIVE ? null : mockWorkList(sample, filter, shown)), [sample, filter, shown])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (pause.current) clearTimeout(pause.current)
    }
  }, [])

  // the live list: asked again when the filter, the size or the tick changes; a slower answer to an older question
  // never replaces a newer one
  useEffect(() => {
    if (!LIVE) return
    const mine = ++sequence.current
    const question: WorkFilter = { q: filter.q, tag: filter.tag, status: filter.status }
    setLive((prev) => (prev.load === 'ready' ? { ...prev, refreshing: true } : { ...EMPTY, statuses: prev.statuses }))
    Promise.all([fetchWork(question, shown), fetchWorkTags()]).then(
      ([page, vocabulary]) => {
        if (!alive.current || mine !== sequence.current) return
        setLive((prev) => ({
          load: 'ready',
          items: page.items,
          more: page.more,
          vocabulary,
          statuses: mergeStatuses(prev.statuses, page.items),
          refreshing: false,
          notice: '',
        }))
      },
      (err: unknown) => {
        if (!alive.current || mine !== sequence.current) return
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
  }, [filter.q, filter.tag, filter.status, shown, tick])

  // work changes while the page is open: refresh at most once per SETTLE_MS of task/project events
  useEffect(() => {
    if (!LIVE) return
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

  const setQuery = useCallback((text: string) => {
    setQueryText(text)
    if (pause.current) clearTimeout(pause.current)
    pause.current = null
    if (!LIVE) {
      setShown(WORK_PAGE)
      return
    }
    pause.current = setTimeout(() => {
      pause.current = null
      setAsked(text.trim().slice(0, 200))
      setShown(WORK_PAGE)
    }, SEARCH_MS)
  }, [])

  const toggleTag = useCallback((t: string) => {
    setTag((cur) => (cur === t ? '' : t))
    setShown(WORK_PAGE)
  }, [])

  const setStatus = useCallback((s: string) => {
    setStatusValue(s)
    setShown(WORK_PAGE)
  }, [])

  const clearFilters = useCallback(() => {
    if (pause.current) clearTimeout(pause.current)
    pause.current = null
    setQueryText('')
    setAsked('')
    setTag('')
    setStatusValue('')
    setShown(WORK_PAGE)
  }, [])

  const showMore = useCallback(() => setShown((n) => Math.min(WORK_MOST, n + WORK_PAGE)), [])
  const reload = useCallback(() => setTick((t) => t + 1), [])

  const saveTags = useCallback(async (item: WorkItem, typed: string[]): Promise<string | null> => {
    const checked = checkTags(typed)
    if (checked.error) return checked.error
    if (!LIVE) {
      setSample((all) => all.map((i) => (i.key === item.key ? { ...i, tags: checked.tags } : i)))
      return null
    }
    try {
      const kept = await saveWorkTags(item.kind, item.id, checked.typed)
      if (alive.current) {
        setLive((prev) => ({ ...prev, items: prev.items.map((i) => (i.key === item.key ? { ...i, tags: kept } : i)) }))
        setTick((t) => t + 1) // the tag counts and the filtered list follow the new tags
      }
      return null
    } catch (err) {
      return tagSaveErrorWords(err)
    }
  }, [])

  const loadSummary = useCallback((projectId: string) => {
    const now = summariesNow.current[projectId]
    if (now && now.status !== 'error') return
    if (!LIVE) {
      setSummaries((all) => ({ ...all, [projectId]: { status: 'ready', summary: mockWorkSummary(projectId) } }))
      return
    }
    setSummaries((all) => ({ ...all, [projectId]: { status: 'loading' } }))
    fetchWorkSummary(projectId).then(
      (summary) => {
        if (alive.current) setSummaries((all) => ({ ...all, [projectId]: { status: 'ready', summary } }))
      },
      (err: unknown) => {
        if (alive.current) setSummaries((all) => ({ ...all, [projectId]: { status: 'error', ...summaryErrorWords(err) } }))
      },
    )
  }, [])

  const list: ListState = sampleList ? { ...EMPTY, load: 'ready', ...sampleList } : live
  return {
    ...list,
    query,
    filter,
    filtered: Boolean(query.trim() || tag || status),
    shown,
    capped: list.more && shown >= WORK_MOST,
    summaries,
    setQuery,
    toggleTag,
    setStatus,
    clearFilters,
    showMore,
    reload,
    saveTags,
    loadSummary,
  }
}
