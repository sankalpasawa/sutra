import '../styles/library.css'
import { useEffect, useMemo } from 'react'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { fetchResults } from '../api/results'
import { syncDue } from '../api/sharedLibrary'
import { useSharedLibrary } from '../hooks/useSharedLibrary'
import { useTeamList } from '../hooks/useTeamList'
import { ShelvesContext, useShelfCounts } from './library/LibraryPage'
import type { Shelves } from './library/LibraryPage'
import { ReadSkill } from './library/ReadSkill'
import { ResultsShelf } from './library/ResultsShelf'
import { SkillsShelf } from './library/SkillsShelf'
import { TemplatesShelf } from './library/TemplatesShelf'
import { OLD_ARTIFACTS_TAB, addressOf, entryOf, isLibraryTab, libraryParams } from './library/libraryParams'
import { useRead } from './team/side/useRead'

/** Opening the Library looks once by itself when the last look failed or is old; one that fails again is not tried in a loop, nor again on every visit. */
let looked = 0
const LOOK_AGAIN_MS = 10 * 60_000

/** The Library: what the builders start from (templates), what they know (skills), and what was made (results). Everything that is open stands in the
 *  address (library/libraryParams.ts), so other pages link to one template or one skill, and Back closes it. */
export function LibraryScreen(): ReactElement {
  const [params, setParams] = useSearchParams()
  const { tab, read } = addressOf(params)
  const entry = entryOf(params)
  const { teams } = useTeamList()
  const dept = teams[0]?.id ?? ''
  const shared = useSharedLibrary(dept)
  const results = useRead(fetchResults, '')
  const { counts, count } = useShelfCounts()

  // an address that names a shelf that does not exist is Templates, and says so; `?tab=catalog` is an older name of the results
  const named = params.get('tab')
  useEffect(() => {
    if (named === null || isLibraryTab(named)) return
    const next = named === OLD_ARTIFACTS_TAB ? new URLSearchParams(params) : libraryParams({ tab: 'templates' })
    if (named === OLD_ARTIFACTS_TAB) next.set('tab', 'artifacts')
    setParams(next, { replace: true })
  }, [named, params, setParams])

  const { sync } = shared
  const due = shared.status === 'ready' && syncDue(shared.data, Date.now())
  useEffect(() => {
    if (!due || Date.now() - looked < LOOK_AGAIN_MS) return
    looked = Date.now()
    void sync()
  }, [due, sync])

  const made = results.read.status === 'ready' ? results.read.data.length : undefined
  const value = useMemo(
    (): Shelves => ({
      counts: made === undefined ? counts : { ...counts, artifacts: made },
      count,
      results,
      dept,
      nameOf: (id) => teams.find((t) => t.id === id)?.name ?? id,
      shared: shared.status === 'ready' && (shared.data.connected || shared.data.error !== '') ? { data: shared.data, syncing: shared.syncing, failed: shared.failed, sync } : null,
    }),
    [counts, count, made, results, dept, teams, shared, sync],
  )
  if (tab === 'skills' && read && entry) return <ReadSkill entry={entry} />
  return <ShelvesContext.Provider value={value}>{tab === 'skills' ? <SkillsShelf entry={entry} /> : tab === 'artifacts' ? <ResultsShelf entry={entry} /> : <TemplatesShelf entry={entry} />}</ShelvesContext.Provider>
}
