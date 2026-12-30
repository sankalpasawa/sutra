import { useEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchFileText, fileFrameSrc } from '../../api/teamResult'
import type { StudioPart } from '../../api/teamRun'
import type { ArtifactList, Deliverable } from '../../api/teamRun'
import { Disclosure } from '../../components/ui/Disclosure'
import { PageFrame } from '../../components/ui/PageFrame'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { doneFlag, FLAG_WORDS } from './PartCard'
import type { DoneFlag } from './PartCard'
import { TeamAvatar } from './TeamAvatar'
import { changeDraft, pageSections, parsePageParts, WHOLE_PAGE_DRAFT } from './page/pageParts'
import type { PageLandmark } from './page/pageParts'
import { PERSONAS } from './persona'
import { isSettled } from './phase'
import { usePageReload } from './page/usePageReload'
import '../../styles/team-page.css'

const ROWS = 8

/** The deliverable that is the page: the run's own list names it (a `page` form), never a guess from a file name. */
export const pageOf = (list: ArtifactList | null): Deliverable | null => list?.deliverables.find((d) => d.form === 'page') ?? null

/** What each part of the plan says about itself, in the words of the Made tab's cards. */
function sectionNote(p: StudioPart, waiting: boolean): string {
  const who = PERSONAS[p.person]
  if (p.st === 'done') return doneFlag(p) ? FLAG_WORDS[doneFlag(p) as DoneFlag].tag : 'Done'
  if (p.st === 'doing' || p.st === 'fix') return `${who.name} is ${p.fixing || p.st === 'fix' ? 'fixing' : who.verb} this`
  if (p.st === 'ask') return 'Waiting on your answer'
  if (p.st === 'bad') return "Couldn't be made"
  return waiting ? 'Up next' : 'Not made in this run'
}

/** The plan's parts that build the page, a page of rows at a time. A row opens its part's drawer when the host has one (`onOpen`); without, it is a plain row. */
function SectionRows({ rows, waiting, onOpen }: { rows: StudioPart[]; waiting: boolean; onOpen?: (sec: string) => void }): ReactElement {
  const pager = usePagedList({ total: rows.length, defaultSize: ROWS })
  return (
    <>
      <ul className="pp-list">
        {pageSlice(rows, pager).map((p) => {
          const cells = (
            <>
              <TeamAvatar who={p.person} size={20} />
              <span className="pp-row-name trunc">{p.name}</span>
              <span className="pp-row-note trunc">{sectionNote(p, waiting)}</span>
            </>
          )
          return (
            <li key={p.sec}>
              {onOpen ? (
                <button type="button" className={`pp-row ${p.st}`} onClick={() => onOpen(p.sec)}>
                  {cells}
                </button>
              ) : (
                <div className={`pp-row ${p.st}`}>{cells}</div>
              )}
            </li>
          )
        })}
      </ul>
      <Pagination list={pager} label="Parts of the plan" />
    </>
  )
}

/** The parts of the page itself (read from its source), each with its own "Ask for a change" when the host has a chat to ask in (`onAsk`), a page of rows at a time. */
function LandmarkRows({ rows, onAsk }: { rows: PageLandmark[]; onAsk?: (draft: string) => void }): ReactElement {
  const pager = usePagedList({ total: rows.length, defaultSize: ROWS })
  return (
    <>
      <ul className="pp-list">
        {pageSlice(rows, pager).map((l) => (
          <li key={l.id} className="pp-part">
            <span className="pp-kind">{l.kind}</span>
            <span className="pp-row-name trunc" title={l.title}>
              {l.title}
            </span>
            {onAsk && (
              <button type="button" className="btn ghost pp-ask" aria-label={`Ask for a change to ${l.title}`} onClick={() => onAsk(changeDraft(l.title))}>
                Ask for a change
              </button>
            )}
          </li>
        ))}
      </ul>
      <Pagination list={pager} label="Parts of the page" />
    </>
  )
}

type Source = { status: 'loading' } | { status: 'ready'; parts: PageLandmark[] } | { status: 'failed' }

/** The page's source as text (`GET /api/artifact`, at most 2 MB), parsed into its parts. Read again whenever `again` moves (the page changed).
 *  The text is parsed in a detached document and dropped: it is never inserted into the app. */
function usePageSource(dept: string, file: string | null, run: string | undefined, again: number): Source {
  const [read, setRead] = useState<Source>({ status: 'loading' })
  // another page (or another saved run) is another source; a reload of the same page keeps the parts shown until the new ones arrive
  useEffect(() => setRead({ status: 'loading' }), [dept, file, run])
  useEffect(() => {
    if (!file) return
    let alive = true
    fetchFileText(dept, file, run).then(
      (text) => alive && setRead({ status: 'ready', parts: parsePageParts(text) }),
      () => alive && setRead({ status: 'failed' }),
    )
    return () => {
      alive = false
    }
  }, [dept, file, run, again])
  return read
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** The Page tab: the page the team is building, live, in the sandboxed frame at laptop or phone width; beside it how far each part of the plan is,
 *  and the parts of the page with a way to ask for a change to one of them (which opens Asha's chat with the sentence started; nothing is sent).
 *  The team page gives it `onAsk` and `onOpenPart`; the project page's Page tab has no Asha chat or part drawer to open, gives neither, and the
 *  asks and the clickable rows are then not drawn. */
export function PagePreview({
  dept,
  run,
  parts,
  list,
  live,
  waiting,
  onAsk,
  onOpenPart,
}: {
  dept: string
  run: string | undefined
  parts: readonly StudioPart[]
  /** What the run made so far (`GET /api/artifacts`); null until the first read. */
  list: ArtifactList | null
  live: boolean
  /** The run is going or waits on an answer: what "up next" says. */
  waiting: boolean
  /** Asha's chat opens with this in the message box. */
  onAsk?: (draft: string) => void
  onOpenPart?: (sec: string) => void
}): ReactElement {
  const page = pageOf(list)
  const sections = useMemo(() => pageSections(parts), [parts])
  const again = usePageReload(live && !run)
  const source = usePageSource(dept, page?.file ?? null, run, again)
  const done = sections.filter(isSettled).length
  const found = page && source.status === 'ready' ? source.parts : []
  return (
    <div className="pp">
      <div className="pp-main">
        {page ? (
          <PageFrame
            src={fileFrameSrc(dept, page.file, run)}
            title={page.label}
            reload={again}
            bar={live && !run ? 'Live preview: it reloads as the team works' : 'The page as it was made'}
          />
        ) : (
          <p className="team-none">{sections.length ? 'The page is not written yet. It shows here as soon as the team has made the first part.' : 'No page yet. It shows here, live, once the team starts building it.'}</p>
        )}
      </div>
      <div className="pp-side">
        {onAsk && (
          <button type="button" className="btn pp-whole" onClick={() => onAsk(WHOLE_PAGE_DRAFT)}>
            Ask for a change to the page
          </button>
        )}
        {sections.length > 0 && (
          <Disclosure title="Parts of the plan" meta={`${done} of ${sections.length} made`}>
            <SectionRows rows={sections} waiting={waiting} onOpen={onOpenPart} />
          </Disclosure>
        )}
        {page && (
          <Disclosure title="Parts of the page" meta={source.status === 'ready' ? count(found.length, 'part') : undefined}>
            {source.status === 'loading' ? (
              <p className="team-none" role="status">
                Reading the page…
              </p>
            ) : source.status === 'failed' ? (
              <p className="team-none" role="alert">
                {`The page could not be read, so its parts are not listed.${onAsk ? ' You can still ask for a change to the page.' : ''}`}
              </p>
            ) : found.length ? (
              <LandmarkRows rows={found} onAsk={onAsk} />
            ) : (
              <p className="team-none">{`The page has no parts to name yet.${onAsk ? ' Ask for a change to the page as a whole.' : ''}`}</p>
            )}
          </Disclosure>
        )}
      </div>
    </div>
  )
}
