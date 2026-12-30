import '../../styles/settings-folder.css'
import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { failureWords } from '../../api/settings'
import { clearWorkdir, saveWorkdir, saveWorkdirAccess, WORKDIR_REFUSED } from '../../api/workdir'
import type { Access, Workdir } from '../../api/workdir'
import { fetchProjectFolders } from '../../api/projectFolders'
import type { ProjectFolder } from '../../api/projectFolders'
import { Button } from '../../components/ui/Button'
import { Seg } from '../../components/ui/controls'
import { Icon } from '../../components/ui/Icon'
import { Row, Table } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { useLiveData, useWorkdir, useWriter } from '../../hooks/useSettings'
import { teamRoute } from '../../lib/routes'
import { CopyIt } from './CopyIt'
import { headOf, Part, problemOf, Ready, Said } from './pieces'
import { SettingsFrame } from './SettingsFrame'

/** The folder dialog of the desktop app (desktop/src/preload.js). In a browser there is none, and the path is written by hand. */
interface DesktopBridge {
  chooseFolder?: () => Promise<unknown>
}
const folderBridge = (): DesktopBridge | null => {
  const b = (window as unknown as { sutraDesktop?: DesktopBridge }).sutraDesktop
  return b && typeof b.chooseFolder === 'function' ? b : null
}

const ACCESS: ReadonlyArray<{ value: Access; label: string }> = [
  { value: 'edit', label: 'Read and change' },
  { value: 'read', label: 'Only read' },
]

function headline(d: Workdir): { h1: string; sub: string } {
  if (!d.path) return { h1: 'The teams see none of your files.', sub: 'Choose a folder, and they can work with what is in it. Until then they see only the files that you give them.' }
  if (!d.usable) return { h1: 'The folder cannot be used now.', sub: `${d.problem || 'It cannot be read.'} Until then the teams work without it.` }
  return { h1: `The teams work in ${d.path}.`, sub: 'A project keeps its own work in its own folder. It can be somewhere else.' }
}

function Can({ yes, name, sub }: { yes?: boolean; name: string; sub: string }): ReactElement {
  return (
    <li className="wf-can">
      {yes ? (
        <Mark state="done" size={15} label="yes" />
      ) : (
        <span className="k-bad" role="img" aria-label="no">
          <Icon name="x" size={15} />
        </span>
      )}
      <div>
        <div className="k-t14">{name}</div>
        <div className="k-t13 k-m">{sub}</div>
      </div>
    </li>
  )
}

const PREVIEW_ROWS = 8

function Inside({ d }: { d: Workdir }): ReactElement | null {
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

const FOLDER_COLS = [{ name: 'Project', width: 'minmax(0,1fr)' }, { name: 'Folder', width: 'minmax(0,1.6fr)' }, { name: 'The team may', width: '150px' }]

/** Every project works in a folder of its own; what its team may do there was chosen when the project was made. */
function Projects(): ReactElement | null {
  const { state, reload } = useLiveData(fetchProjectFolders)
  if (state.status === 'ready' && state.data.length === 0) return null
  return (
    <Part title="The folders of your projects">
      <Ready state={state} what="the folders of your projects" rows={3} onRetry={() => void reload()}>
        {(rows: ProjectFolder[]) => (
          <div className="st-table">
            <Table label="The folders of your projects" cols={FOLDER_COLS}>
              {rows.map((r) => (
                <Row
                  key={r.id}
                  cells={[
                    <Link key="p" to={teamRoute(r.id)} className="k-lk wf-name">
                      <Icon name="folder" size={15} />
                      <span className="k-ell">{r.name}</span>
                    </Link>,
                    <span key="f" className="k-f2 wf-path" title={r.path}>
                      {r.path}
                    </span>,
                    <span key="a" className={r.usable ? 'k-f2' : 'k-ask'}>
                      {!r.usable ? 'cannot be used now' : r.access === 'read' ? 'only read' : 'read and change'}
                    </span>,
                  ]}
                />
              ))}
            </Table>
          </div>
        )}
      </Ready>
    </Part>
  )
}

/** Settings, Working folder: the one folder of yours the teams work in, what they may do there, and what they never read. */
export function WorkdirPage(): ReactElement {
  const res = useWorkdir()
  const w = useWriter()
  const stored = res.state.status === 'ready' ? res.state.data.path : ''
  const [value, setValue] = useState(stored)
  const bridge = folderBridge()
  useEffect(() => setValue(stored), [stored])

  const apply = (op: () => Promise<Workdir>, said: string): void => {
    void w.run(
      op,
      (d) => {
        res.replace(d)
        setValue(d.path)
        return said
      },
      (err) => failureWords(err, 'That could not be saved, so nothing changed. Try again.', WORKDIR_REFUSED),
    )
  }
  const save = (path: string): void => {
    if (!path.trim()) return w.say('error', 'Write the full path of the folder, for example ~/Documents/my-project.')
    apply(() => saveWorkdir(path), 'Saved. The next message in any chat can read this folder.')
  }
  const choose = async (): Promise<void> => {
    const picked: unknown = await bridge?.chooseFolder?.().catch(() => null)
    if (typeof picked === 'string' && picked.trim()) {
      setValue(picked.trim())
      save(picked)
    }
  }
  const problem = problemOf(w.note)
  return (
    <SettingsFrame on="Working folder" {...headOf(res.state, 'The working folder could not be read.', headline)}>
      <Ready state={res.state} what="the working folder" onRetry={() => void res.reload()}>
        {(d) => (
          <>
            <Part title="The folder">
              <form
                className="st-line"
                onSubmit={(e) => {
                  e.preventDefault()
                  save(value)
                }}
              >
                <input className="k-in" type="text" spellCheck={false} autoComplete="off" maxLength={1024} aria-label="Path of the folder" aria-invalid={problem ? true : undefined} placeholder="~/Documents/my-project" value={value} onChange={(e) => setValue(e.target.value)} />
                {value.trim() !== d.path && value.trim() !== '' && (
                  <Button type="submit" look="primary" disabled={w.busy}>
                    Use this folder
                  </Button>
                )}
                {bridge && (
                  <Button icon="folder" disabled={w.busy} onClick={() => void choose()}>
                    Choose
                  </Button>
                )}
                {d.path && (
                  <Button look="ghost" disabled={w.busy} onClick={() => apply(clearWorkdir, 'The teams see none of your files now.')}>
                    Use none
                  </Button>
                )}
              </form>
              {problem ? (
                <p className="k-t13 k-bad" role="alert">
                  {problem}
                </p>
              ) : (
                <p className="k-t13 k-m">Without a folder, a team sees only the files that you give it.</p>
              )}
              {d.path && (
                <div className="st-row">
                  <div className="k-gr">
                    <div className="k-t14 k-b5">The teams may</div>
                    <div className="k-t13 k-m">{d.access === 'read' ? 'They look at your files and change none of them.' : 'They look at your files, and make and change files for you.'}</div>
                  </div>
                  <Seg
                    small
                    label="What the teams may do"
                    options={ACCESS}
                    value={d.access}
                    onChange={(a) => apply(() => saveWorkdirAccess(a), a === 'read' ? 'Saved. The teams only read this folder.' : 'Saved. The teams may change files in this folder.')}
                  />
                </div>
              )}
            </Part>
            <div className="st-two">
              <Part title="A team may read">
                <ul className="wf-cans">
                  <Can yes name="Every file in the folder" sub="what it reads goes to your own Claude or Codex, like any message you type" />
                  <Can yes name="What it made itself" sub="also from earlier runs" />
                  <Can yes name="The rules of the folder" sub={d.instructions ? `it follows the file ${d.instructions}` : 'a file CLAUDE.md or AGENTS.md in it is followed'} />
                </ul>
              </Part>
              <Part title="A team never reads">
                <ul className="wf-cans">
                  <Can name="Anything outside the folder" sub="your other files stay closed" />
                  <Can name="Keys and passwords" sub="the places where programs keep them, and the app’s own file of keys" />
                </ul>
              </Part>
            </div>
            <Inside d={d} />
            <Projects />
          </>
        )}
      </Ready>
      <Said note={w.note} />
    </SettingsFrame>
  )
}
