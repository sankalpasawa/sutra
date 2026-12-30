import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'
import { fetchSkills, fetchTemplates } from '../../api/libraryItems'
import type { Result } from '../../api/results'
import type { SharedStatus } from '../../api/sharedLibrary'
import { Button } from '../../components/ui/Button'
import { Page } from '../../components/ui/Page'
import { Tabs } from '../../components/ui/controls'
import type { Read } from '../team/side/useRead'
import { SharedPanel, lookedWords } from './SharedPanel'
import { LIBRARY_TABS } from './libraryParams'
import type { LibraryTab } from './libraryParams'
import { useLibraryAddress } from './pieces'

const ICONS = { templates: 'tree', skills: 'library', artifacts: 'box' } as const

/** What every shelf shares: how much is on each of them, the results, and the library that everyone who uses Sutra shares. */
export interface Shelves {
  counts: Partial<Record<LibraryTab, number>>
  /** A shelf that was read says how much is on it, so its number and its list cannot differ. */
  count: (tab: LibraryTab, n: number) => void
  results: { read: Read<Result[]>; again: () => void }
  shared: { data: SharedStatus; syncing: boolean; failed: boolean; sync: () => Promise<void> } | null
  /** The team that asks for the shared library: it is one for the whole app, so any team may. */
  dept: string
  /** A team's name; its id when it is not there any more. */
  nameOf: (team: string) => string
}
export const ShelvesContext = createContext<Shelves | null>(null)
export function useShelves(): Shelves {
  const s = useContext(ShelvesContext)
  if (!s) throw new Error('a shelf stands inside the Library')
  return s
}

/** How much is on the shelves that are not open, read once. */
export function useShelfCounts(): Pick<Shelves, 'counts' | 'count'> {
  const [counts, setCounts] = useState<Shelves['counts']>({})
  const count = useRef((tab: LibraryTab, n: number) => setCounts((c) => (c[tab] === n ? c : { ...c, [tab]: n }))).current
  useEffect(() => {
    const one = { offset: 0, limit: 1 }
    fetchTemplates(one).then((p) => count('templates', p.counts.all ?? p.total), () => undefined)
    fetchSkills(one).then((p) => count('skills', p.total), () => undefined)
  }, [count])
  return { counts, count }
}

/** The frame of a shelf: its name among the three, its one sentence, its tools, its list, and what is open beside it. */
export function LibraryPage({ tab, h1, sub, tools, right, onClose, children }: { tab: LibraryTab; h1: string; sub: string; tools?: ReactNode; right?: ReactNode; onClose: () => void; children: ReactNode }): ReactElement {
  const { counts, shared } = useShelves()
  const { to } = useLibraryAddress()
  const [news, setNews] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const open = Boolean(right)
  useEffect(() => {
    if (open) setNews(false)
  }, [open])

  /** The cross and Escape close what is beside the list, and the focus goes back to its row. */
  const back = (): void => {
    const row = box.current?.querySelector<HTMLElement>('.k-tr.on button')
    if (news) setNews(false)
    else onClose()
    row?.focus()
  }
  const keys = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented || !(open || news)) return
    if (e.target instanceof HTMLInputElement && e.target.value) return
    back()
  }
  return (
    <div className="k-screen lb" ref={box} onKeyDown={keys}>
      <Page
        label="Library"
        shows={tab}
        title="Library"
        tabs={<Tabs label="Shelves" on={tab} items={LIBRARY_TABS.map((t) => ({ ...t, icon: ICONS[t.key], count: counts[t.key] }))} onPick={(next) => to({ tab: next, q: undefined, origin: undefined, standing: undefined, kind: undefined, team: undefined, entry: undefined, family: undefined, read: undefined })} />}
        actions={
          tab !== 'artifacts' &&
          shared && (
            <Button
              look="ghost"
              icon="refresh"
              on={news}
              disabled={shared.syncing}
              title={`From the library that everyone who uses Sutra shares. ${lookedWords(shared.data)}`}
              onClick={() => {
                onClose()
                setNews(true)
                void shared.sync()
              }}
            >
              {shared.syncing ? 'Looking' : 'Get the newest'}
            </Button>
          )
        }
        h1={h1}
        sub={sub}
        tools={tools}
        right={news && shared ? <SharedPanel data={shared.data} syncing={shared.syncing} failed={shared.failed} onLook={() => void shared.sync()} onClose={back} /> : right}
      >
        {children}
      </Page>
    </div>
  )
}
