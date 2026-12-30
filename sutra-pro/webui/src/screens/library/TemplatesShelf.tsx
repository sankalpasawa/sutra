import { useEffect } from 'react'
import type { ReactElement } from 'react'
import { originsOf } from '../../api/libraryItems'
import type { LibraryTemplate, OriginFilter } from '../../api/libraryItems'
import { Button } from '../../components/ui/Button'
import { Face } from '../../components/ui/Face'
import { Row, Table } from '../../components/ui/lists'
import { Pager } from '../../components/ui/Pager'
import { Failed, Nothing, Waiting } from '../../components/ui/States'
import { Seg } from '../../components/ui/controls'
import { day } from '../../lib/when'
import { LibraryPage, useShelves } from './LibraryPage'
import { TemplatePanel } from './TemplatePanel'
import { familyOf, libraryEntry } from './libraryParams'
import type { LibraryEntry } from './libraryParams'
import { Find, Line, Passed, useLibraryAddress } from './pieces'
import { useLibraryPager } from './useLibraryPager'
import { hiddenWords, tagOf, templateAbout, templateTitle, usedBy } from './words'
import { several } from '../../lib/words'

const COLS = [
  { name: 'Template', width: 'minmax(120px, 210px)' },
  { name: 'What it gives a builder', width: 'minmax(0, 1fr)' },
  { name: 'From', width: '176px' },
  { name: 'Checks passed', width: '150px' },
  { name: 'Used', width: '52px', right: true },
  { name: 'Last', width: '84px', right: true },
]
const BESIDE = [COLS[0], COLS[1], COLS[4], COLS[5]]

const From = ({ t }: { t: LibraryTemplate }): ReactElement =>
  t.origin === 'agent' ? (
    <span className="k-row k-f2 lb-from">
      <Face kind="builder" size={18} />
      made by a builder
    </span>
  ) : (
    <span className="k-f2">came with Sutra</span>
  )

/** In place of a sentence that nobody wrote: the work it was made in ("From Studio booking, W3"); '' when that is not known. */
const madeFrom = (t: LibraryTemplate): string => (t.madeIn ? `From ${[t.madeIn, tagOf(t.madeBy)].filter(Boolean).join(', ')}` : '')

/** The shelf of templates: what each gives a builder, where it comes from, and how the workflows that used it went. One opens beside the list. */
export function TemplatesShelf({ entry }: { entry: LibraryEntry | null }): ReactElement {
  const { address, to, open } = useLibraryAddress()
  const { counts, count } = useShelves()
  const origin = address.origin ?? 'all'
  const q = address.q ?? ''
  const { list, items } = useLibraryPager('template', { origins: originsOf(origin), q })
  const page = items.page
  const c = page?.counts
  const all = c ? (c.all ?? c.base + c.starter + c.agent) : counts.templates
  useEffect(() => {
    if (c && all !== undefined) count('templates', all)
  }, [c, all, count])

  const isOn = (t: LibraryTemplate): boolean => entry !== null && t.name.toLowerCase() === entry.name.toLowerCase() && (!address.family || t.family === address.family)
  const seg = (value: OriginFilter, label: string, n: number | undefined): { value: OriginFilter; label: string } => ({ value, label: n === undefined ? label : `${label} ${n}` })
  return (
    <LibraryPage
      tab="templates"
      h1={all === undefined ? 'What the builders start from.' : all === 0 ? 'There are no templates yet.' : `The builders start from ${several(all, 'template')}.`}
      sub="A template is the shape of a file. Code checks each file against it, so nothing is forgotten."
      onClose={() => open({ entry: undefined })}
      right={entry && <TemplatePanel key={`${entry.name}|${address.family ?? ''}`} entry={entry} family={address.family ? familyOf(new URLSearchParams({ family: address.family })) : null} onClose={() => open({ entry: undefined })} />}
      tools={
        <>
          <Seg small label="Which templates" value={origin} onChange={(v) => to({ origin: v, entry: undefined, family: undefined })} options={[seg('all', 'All', all), seg('builtin', 'Came with Sutra', c && c.base + c.starter), seg('agent', 'Made by builders', c?.agent)]} />
          <span className="k-gr" />
          <Find label="Find a template" value={q} width={entry ? 180 : 260} onCommit={(text) => to({ q: text, entry: undefined, family: undefined }, true)} />
        </>
      }
    >
      {items.status === 'loading' && <Waiting rows={8} label="Loading the templates" />}
      {items.status === 'error' && <Failed title="The templates could not be read" error={items.error} onRetry={items.reload} />}
      {page &&
        (page.items.length > 0 ? (
          <div className={`lb-rows${entry ? '' : ' lb-templates'}`} aria-busy={items.busy || undefined}>
            <Table label="Templates" cols={entry ? BESIDE : COLS}>
              {page.items.map((t) => {
                const used = usedBy(t)
                const middle = [<From key="f" t={t} />, <Passed key="p" passed={t.passed} of={t.checked} none={used > 0 ? 'not recorded' : 'not used yet'} />]
                return (
                  <Row
                    key={t.id}
                    on={isOn(t)}
                    onOpen={() => open(isOn(t) ? { entry: undefined } : { entry: libraryEntry(t.name, t.version.replace(/^v/, '')), family: t.family ?? undefined })}
                    cells={[<Line key="n">{templateTitle(t.name)}</Line>, <Line key="a" soft>{t.about ?? (templateAbout(t.name) || madeFrom(t))}</Line>, ...(entry ? [] : middle), used, <span key="l" className="k-m">{t.lastUsed ? day(`${t.lastUsed}T12:00:00`) : 'never'}</span>]}
                  />
                )
              })}
            </Table>
          </div>
        ) : (
          <Nothing title={q ? `No template matches “${q}”` : 'Nothing here yet'} text={q ? 'Try a shorter word.' : 'A builder makes one when no other fits its work.'}>
            {(q || origin !== 'all') && <Button onClick={() => to({ q: undefined, origin: undefined })}>Show all</Button>}
          </Nothing>
        ))}
      <div className="lb-pager">
        <Pager list={list} label="Templates" />
        {c && hiddenWords(c) && <p className="k-t13 k-m">{hiddenWords(c)}</p>}
      </div>
    </LibraryPage>
  )
}
