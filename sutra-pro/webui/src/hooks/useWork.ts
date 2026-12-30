import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApiError } from '../api/client'
import { subscribeEvents } from '../api/events'
import { WORK_STATES, checkTags, fetchWorkPage, fetchWorkTags, fetchWorkTotals, saveWorkTags, tagSaveErrorWords } from '../api/work'
import type { WorkFilter, WorkItem, WorkState, WorkTag, WorkTotals } from '../api/work'
import { usePagedList, useRequestSequence } from './usePagedList'
import type { PagedList } from './usePagedList'

/** Rows on a page of the list. */
export const WORK_PAGE_SIZE = 25
/** Events that change the list, and how long a burst of them is gathered before one refresh. */
const REFRESH_ON = new Set(['task.updated', 'project.created', 'project.updated'])
const SETTLE_MS = 1500

/** 'off': the server has no Work routes (SUTRA_WORK_V1 is off, so every path is a 404). */
export type WorkLoad = 'loading' | 'ready' | 'off' | 'error'

interface ListState {
  load: WorkLoad
  /** The rows of the page on screen. */
  items: WorkItem[]
  totals: WorkTotals | null
  /** A refresh failed: what is shown is the last list that loaded. */
  stale: boolean
  /** Why the first read failed. */
  error?: unknown
}

export interface WorkView extends ListState {
  /** What the list on screen was asked for: `q`, `tag` and `state` of the address. */
  filter: WorkFilter
  /** Every tag in use, most used first. */
  tags: WorkTag[]
  pager: PagedList
  /** The item that stands open beside the list (`open` of the address, `kind:id`). */
  open: string
  setOpen: (key: string) => void
  /** Changes a filter: a new list, from page 1, with nothing open. */
  filterBy: (part: Partial<WorkFilter>, replace?: boolean) => void
  reload: () => void
  /** Replaces an item's tags. Resolves to null when saved, else to a sentence that says why not. */
  saveTags: (item: WorkItem, typed: string[]) => Promise<string | null>
}

const EMPTY: ListState = { load: 'loading', items: [], totals: null, stale: false }
const keyOf = (f: WorkFilter): string => `${f.q}\n${f.tag}\n${f.state}`

function filterOf(params: URLSearchParams): WorkFilter {
  const state = params.get('state') ?? ''
  return {
    q: (params.get('q') ?? '').trim().slice(0, 200),
    tag: (params.get('tag') ?? '').trim(),
    state: (WORK_STATES as readonly string[]).includes(state) ? (state as WorkState) : '',
  }
}

/** The Work list: everything you asked for, by words, by tag and by state. The filters, the page and the open item are in the address, so a link or a
 *  reload shows the same. A slower answer to an older page or filter never replaces a newer one. */
export function useWork(): WorkView {
  const [params, setParams] = useSearchParams()
  const filter = useMemo(() => filterOf(params), [params])
  const [tick, setTick] = useState(0)
  const [list, setList] = useState<ListState>(EMPTY)
  const [tags, setTags] = useState<WorkTag[]>([])
  // the total is kept with the filters it was counted for: another filter has none yet, so its page is never clamped by an old one
  const [counted, setCounted] = useState<{ key: string; total: number } | null>(null)
  const pager = usePagedList({ total: counted && counted.key === keyOf(filter) ? counted.total : null, defaultSize: WORK_PAGE_SIZE, mode: 'url' })
  const { page, limit } = pager
  const { begin } = useRequestSequence()
  const now = useRef({ params, setParams })
  now.current = { params, setParams }

  useEffect(() => {
    const current = begin()
    const asked: WorkFilter = { q: filter.q, tag: filter.tag, state: filter.state }
    setList((was) => (was.load === 'ready' ? was : EMPTY))
    Promise.all([fetchWorkPage(asked, page, limit), fetchWorkTotals(asked)]).then(
      ([items, totals]) => {
        if (!current()) return
        setCounted({ key: keyOf(asked), total: totals.total })
        // the address named a page past the end: the pager clamps now that the count is known, and that asks again
        if (page > Math.max(1, Math.ceil(totals.total / limit))) return
        setList({ load: 'ready', items, totals, stale: false })
      },
      (err: unknown) => {
        if (!current()) return
        if (err instanceof ApiError && err.status === 404) setList({ ...EMPTY, load: 'off' })
        else setList((was) => (was.load === 'ready' ? { ...was, stale: true } : { ...EMPTY, load: 'error', error: err }))
      },
    )
  }, [begin, filter.q, filter.tag, filter.state, page, limit, tick])

  useEffect(() => {
    let alive = true
    fetchWorkTags().then(
      (all) => alive && setTags(all),
      () => undefined, // the list has its own error; without the tags there is only no filter for them
    )
    return () => {
      alive = false
    }
  }, [tick])

  useEffect(() => {
    let later: ReturnType<typeof setTimeout> | null = null
    const stop = subscribeEvents(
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
      stop()
    }
  }, [])

  const filterBy = useCallback((part: Partial<WorkFilter>, replace = false): void => {
    const next = { ...filterOf(now.current.params), ...part }
    const to = new URLSearchParams()
    for (const key of ['q', 'tag', 'state'] as const) if (next[key]) to.set(key, next[key])
    now.current.setParams(to, { replace })
  }, [])

  const setOpen = useCallback((key: string): void => {
    const to = new URLSearchParams(now.current.params)
    if (key) to.set('open', key)
    else to.delete('open')
    now.current.setParams(to)
  }, [])

  const reload = useCallback(() => setTick((t) => t + 1), [])

  const saveTags = useCallback(async (item: WorkItem, typed: string[]): Promise<string | null> => {
    const checked = checkTags(typed)
    if (checked.error) return checked.error
    try {
      const kept = await saveWorkTags(item.kind, item.id, checked.typed)
      setList((was) => ({ ...was, items: was.items.map((i) => (i.key === item.key ? { ...i, tags: kept } : i)) }))
      setTick((t) => t + 1) // the numbers and a list that is filtered by a tag follow
      return null
    } catch (err) {
      return tagSaveErrorWords(err)
    }
  }, [])

  return { ...list, filter, tags, pager, open: params.get('open') ?? '', setOpen, filterBy, reload, saveTags }
}
