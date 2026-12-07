import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchMade } from '../../api/agentStory'
import type { MadeFile } from '../../api/agentStory'
import { Disclosure } from '../../components/ui/Disclosure'
import { Icon } from '../../components/ui/Icon'
import { Pagination } from '../../components/ui/Pagination'
import { pageSlice, usePagedList } from '../../hooks/usePagedList'
import { ArtifactDialog } from './ArtifactDialog'
import { GROUP_WORD, inGroups, madeSub } from './madeWords'
import './made-files.css'

/** Files to a page. */
export const MADE_PAGE = 12

type Read = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; files: MadeFile[] }

/** "What the team made" on the Files tab: the files the team's run made (`GET /api/artifacts?dept=`), under Documents, Code and Results, each row with the
 *  workflows that wrote it and its version. A row opens the file in the shared viewer. A closed disclosure, like every dropdown; the owner's own context
 *  files are the tree below it, under "Your files". The engine records no audit result per file, so none is drawn. */
export function MadeFiles({ dept }: { dept: string }): ReactElement {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  const [open, setOpen] = useState<MadeFile | null>(null)
  const heading = useRef<HTMLDivElement>(null)
  const files = read.status === 'ready' ? inGroups(read.files) : []
  const pager = usePagedList({ total: read.status === 'ready' ? files.length : null, defaultSize: MADE_PAGE })

  useEffect(() => {
    let alive = true
    fetchMade(dept).then(
      (got) => alive && setRead({ status: 'ready', files: got }),
      (e: unknown) => alive && setRead({ status: 'error', message: e instanceof Error && e.message ? e.message : 'What the team made could not be read.' }),
    )
    return () => {
      alive = false
    }
  }, [dept])

  const shown = pageSlice(files, pager)
  return (
    <Disclosure title="What the team made" meta={read.status === 'ready' ? String(files.length) : undefined} className="mf">
      {read.status === 'loading' ? (
        <p className="mf-note" role="status">
          Reading what the team made…
        </p>
      ) : read.status === 'error' ? (
        <p className="mf-note" role="alert">
          {read.message}
        </p>
      ) : files.length === 0 ? (
        <p className="mf-note">The team has not made a file yet.</p>
      ) : (
        <>
          <div ref={heading} data-paged-heading tabIndex={-1} className="mf-top">
            {shown.map((f, i) => (
              <div key={f.file} className="mf-item">
                {(i === 0 || shown[i - 1].group !== f.group) && <div className="ft-head">{GROUP_WORD[f.group]}</div>}
                <button type="button" className="ft-row" aria-label={`Open ${f.name}`} onClick={() => setOpen(f)}>
                  <Icon name="file" size={14} className="ft-ico" />
                  <span className="ft-meta">
                    <span className="ft-name">{f.name}</span>
                    <span className="ft-sub">{madeSub(f)}</span>
                  </span>
                </button>
              </div>
            ))}
          </div>
          <Pagination list={pager} label="Files the team made" headingRef={heading} />
        </>
      )}
      {open && <ArtifactDialog dept={dept} file={open.file} title={open.name} onClose={() => setOpen(null)} />}
    </Disclosure>
  )
}
