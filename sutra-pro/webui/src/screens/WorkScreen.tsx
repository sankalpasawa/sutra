import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { WORK_STATES, fetchWorkTotals } from '../api/work'
import type { WorkItem, WorkState, WorkTotals } from '../api/work'
import { Button, LinkButton } from '../components/ui/Button'
import { Icon } from '../components/ui/Icon'
import { Page } from '../components/ui/Page'
import { Failed, Nothing, Waiting } from '../components/ui/States'
import { Seg, Select } from '../components/ui/controls'
import { useSaid } from '../components/ui/useSaid'
import { useWork } from '../hooks/useWork'
import { Find } from './library/pieces'
import { WorkList } from './work/WorkList'
import { WorkPanel } from './work/WorkPanel'
import { STATE_NAMES, headline } from './work/words'
import '../styles/work.css'

const NO_FILTER = { q: '', tag: '', state: '' } as const

/** The whole list in figures, whatever is searched: the page's one sentence is about all your work. */
function useWhole(filtered: boolean, totals: WorkTotals | null): WorkTotals | null {
  const [whole, setWhole] = useState<WorkTotals | null>(null)
  useEffect(() => {
    if (!filtered || !totals) return
    let alive = true
    fetchWorkTotals(NO_FILTER).then(
      (t) => alive && setWhole(t),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [filtered, totals])
  return filtered ? whole : totals
}

/** Work: everything you asked for, by day, newest first. One opens beside the list with how it went and the ways on. */
export function WorkScreen(): ReactElement {
  const { load, items, totals, stale, filter, tags, pager, open, setOpen, filterBy, reload, saveTags } = useWork()
  const { said, say } = useSaid()
  const box = useRef<HTMLDivElement>(null)
  const { q, tag, state } = filter
  const searched = q !== '' || tag !== ''
  const whole = useWhole(searched, totals)
  const search = useCallback((text: string) => filterBy({ q: text }, true), [filterBy])

  // an open item stays open when a refresh moves it to another page
  const kept = useRef<WorkItem | null>(null)
  const chosen = items.find((i) => i.key === open) ?? (kept.current?.key === open ? kept.current : null)
  kept.current = chosen

  const close = (): void => {
    const row = box.current?.querySelector<HTMLElement>('.k-tr.on button')
    setOpen('')
    row?.focus()
  }
  const keys = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented || !open) return
    if (e.target instanceof HTMLInputElement && e.target.value) return
    close()
  }

  const none = load === 'ready' && items.length === 0
  const fresh = none && !searched && state === ''
  const sentence = whole && !fresh ? headline(whole) : null
  const all = totals ? WORK_STATES.reduce((n, s) => n + totals.states[s], 0) : 0
  const word = (name: string, n: number): string => `${name} ${n.toLocaleString('en-US')}`
  return (
    <div className="k-screen wk-page" ref={box} onKeyDown={keys}>
      <Page
        label="Work"
        title="Work"
        h1={sentence?.h1 ?? 'Everything you asked for.'}
        sub={sentence?.sub}
        tools={
          load === 'ready' &&
          !fresh &&
          totals && (
            <>
              <Seg<WorkState | ''> small label="Which work" value={state} onChange={(s) => filterBy({ state: s })} options={[{ value: '', label: word('All', all) }, ...WORK_STATES.map((s) => ({ value: s, label: word(STATE_NAMES[s], totals.states[s]) }))]} />
              {!open && (tags.length > 0 || tag !== '') && (
                <Select small width={140} label="Tag" value={tag} onChange={(t) => filterBy({ tag: t })} options={[{ value: '', label: 'Every tag' }, ...tags.map((t) => ({ value: t.tag, label: t.tag })), ...(tag && !tags.some((t) => t.tag === tag) ? [{ value: tag, label: tag }] : [])]} />
              )}
              <span className="k-gr" />
              <Find label="Find in your work" value={q} width={open ? 200 : 260} onCommit={search} />
            </>
          )
        }
        right={
          open !== '' &&
          load === 'ready' && (
            <WorkPanel
              key={open}
              item={chosen}
              tags={tags}
              onSaveTags={(typed) => (chosen ? saveTags(chosen, typed) : Promise.resolve(null))}
              onClose={close}
              onStarted={(words) => {
                say(words)
                reload()
              }}
            />
          )
        }
      >
        {said}
        {stale && (
          <p className="k-t13 k-m" role="status">
            The list could not be read again just now. This is how it was.{' '}
            <button type="button" className="k-lk blue" onClick={reload}>
              Try again
            </button>
          </p>
        )}
        {load === 'loading' && <Waiting rows={8} label="Loading your work" />}
        {load === 'error' && <Failed title="Your work could not be read" text="Sutra Pro did not answer. Nothing is lost." onRetry={reload} />}
        {load === 'off' && <Nothing title="The work list is switched off" text="This copy of Sutra Pro was started without it (the setting SUTRA_WORK_V1). Your projects stand at the left as always." />}
        {fresh && (
          <Nothing title="Nothing yet" text="Everything you ask for stands here with what it took and what it cost.">
            <LinkButton to="/" icon="plus">
              Ask for something
            </LinkButton>
          </Nothing>
        )}
        {none && !fresh && (
          <Nothing sign={<Icon name="search" size={22} />} title={q ? `Nothing with “${q}”` : 'Nothing of this kind'} text={q ? 'It looks in what you asked for, in the names of projects and in tags.' : undefined}>
            <Button onClick={() => filterBy(NO_FILTER)}>Show all</Button>
            <LinkButton look="ghost" icon="plus" to="/">
              Ask for it
            </LinkButton>
          </Nothing>
        )}
        {items.length > 0 && <WorkList items={items} pager={pager} open={open} onOpen={(key) => setOpen(key === open ? '' : key)} onTag={(t) => filterBy({ tag: t === tag ? '' : t })} />}
      </Page>
    </div>
  )
}
