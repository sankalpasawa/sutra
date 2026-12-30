import { useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { fetchProjectFolders, saveFolderAccess } from '../../api/projectFolders'
import type { ProjectFolder } from '../../api/projectFolders'
import { failureWords } from '../../api/settings'
import type { Access, Workdir } from '../../api/workdir'
import { Select } from '../../components/ui/controls'
import { Icon } from '../../components/ui/Icon'
import { Row, Table } from '../../components/ui/lists'
import { useLiveData, useWriter } from '../../hooks/useSettings'
import { teamRoute } from '../../lib/routes'
import { CopyIt } from './CopyIt'
import { Part, problemOf, Ready, Said } from '../../components/ui/settings'

const FOLDER_COLS = [{ name: 'Folder', width: 'minmax(0,1.6fr)' }, { name: 'Project', width: 'minmax(0,1fr)' }, { name: 'The team may', width: '160px' }]
const MAY: ReadonlyArray<{ value: Access; label: string }> = [
  { value: 'edit', label: 'read and change' },
  { value: 'read', label: 'only read' },
]

/** Every project works in a folder of its own, and each row says what its team may do there. */
export function ProjectFolders(): ReactElement | null {
  const { state, replace } = useLiveData(fetchProjectFolders)
  const w = useWriter()
  if (state.status === 'ready' && state.data.length === 0) return null
  const change = (rows: ProjectFolder[], row: ProjectFolder, access: Access): void => {
    void w.run(
      () => saveFolderAccess(row.id, access),
      () => {
        replace(rows.map((r) => (r.id === row.id ? { ...r, access } : r)))
        return access === 'read' ? `Saved. The team of ${row.name} only reads its folder.` : `Saved. The team of ${row.name} may change files in its folder.`
      },
      (err) =>
        failureWords(err, `What the team of ${row.name} may do could not be saved, so nothing changed. Try again.`, {
          409: `${row.name} is working. You can change what its team may do when it is done.`,
        }),
    )
  }
  const problem = problemOf(w.note)
  return (
    <Part title="The folders of your projects">
      <Ready state={state} what="the folders of your projects" rows={3}>
        {(rows: ProjectFolder[]) => (
          <div className="st-table">
            <Table label="The folders of your projects" cols={FOLDER_COLS}>
              {rows.map((r) => (
                <Row
                  key={r.id}
                  cells={[
                    <span key="f" className="wf-name" title={r.path}>
                      <Icon name="folder" size={15} />
                      <span className="wf-path">{r.path}</span>
                    </span>,
                    <Link key="p" to={teamRoute(r.id)} className="k-lk k-ell" title={r.name}>
                      {r.name}
                    </Link>,
                    r.usable ? (
                      <Select key="a" small label={`What the team of ${r.name} may do`} options={MAY} value={r.access} disabled={w.busy} onChange={(a) => change(rows, r, a)} />
                    ) : (
                      <span key="a" className="k-ask">
                        cannot be used now
                      </span>
                    ),
                  ]}
                />
              ))}
            </Table>
          </div>
        )}
      </Ready>
      {problem && (
        <p className="k-t13 k-bad" role="alert">
          {problem}
        </p>
      )}
      <Said note={w.note} />
    </Part>
  )
}

const PREVIEW_ROWS = 8

export function Inside({ d }: { d: Workdir }): ReactElement | null {
  const [all, setAll] = useState(false)
  if (!d.path || !d.usable || !d.preview) return null
  const { entries, total, capped, readable } = d.preview
  if (!readable) return <Part title="Now in it"><p className="k-t14 k-m">The folder is there, and what is in it cannot be listed.</p></Part>
  const shown = all ? entries : entries.slice(0, PREVIEW_ROWS)
  const more = total - shown.length
  return (
    <Part
      title="Now in it"
      end={<CopyIt text={d.path}>Copy the path</CopyIt>}
    >
      {entries.length === 0 ? (
        <p className="k-t14 k-m">Nothing yet. What a team makes for you here will be listed.</p>
      ) : (
        <>
          <ul className="wf-list" aria-label="What is in the folder">
            {shown.map((e) => (
              <li key={`${e.dir ? 'd' : 'f'}:${e.name}`}>
                <Icon name={e.dir ? 'folder' : 'file'} size={15} />
                <span className="k-ell">{e.name}</span>
              </li>
            ))}
          </ul>
          {more > 0 && (
            <p className="k-t13 k-m">
              {entries.length > shown.length ? (
                <button type="button" className="k-lk" onClick={() => setAll(true)}>
                  Show {entries.length - shown.length} more
                </button>
              ) : (
                `And ${capped ? 'at least ' : ''}${more.toLocaleString('en-US')} more. The teams see all of them.`
              )}
            </p>
          )}
        </>
      )}
    </Part>
  )
}
