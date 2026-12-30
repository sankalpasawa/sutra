import '../../styles/settings-folder.css'
import { useState } from 'react'
import type { ReactElement } from 'react'
import { failureWords } from '../../api/settings'
import { clearWorkdir, saveWorkdir, saveWorkdirAccess, WORKDIR_REFUSED } from '../../api/workdir'
import type { Access, Workdir } from '../../api/workdir'
import { Button } from '../../components/ui/Button'
import { Seg } from '../../components/ui/controls'
import { Icon } from '../../components/ui/Icon'
import { Mark } from '../../components/ui/Mark'
import { useWorkdir, useWriter } from '../../hooks/useSettings'
import { useKept } from '../../lib/keptRequest'
import { exampleFolder } from '../../lib/paths'
import { headOf, Part, problemOf, Ready, Said } from '../../components/ui/settings'
import { SettingsFrame } from '../../components/ui/SettingsFrame'
import { Inside, ProjectFolders } from './WorkdirFolders'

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

/** Settings, Working folder: the one folder of yours the teams work in, what they may do there, and what they never read. */
export function WorkdirPage(): ReactElement {
  const res = useWorkdir()
  const w = useWriter()
  const stored = res.state.status === 'ready' ? res.state.data.path : ''
  const [typed, setTyped] = useKept<string | null>('settings', 'workdir', null)
  const [was, setWas] = useState<Workdir | null>(null)
  const value = typed ?? stored
  const bridge = folderBridge()

  /** `after`: what stands in the box when it is saved, null for the folder in use. A change of what the teams may do leaves the box alone. */
  const apply = (op: () => Promise<Workdir>, said: string, after?: string | null): void => {
    void w.run(
      op,
      (d) => {
        res.replace(d)
        if (after !== undefined) setTyped(after)
        return said
      },
      (err) => failureWords(err, 'That could not be saved, so nothing changed. Try again.', WORKDIR_REFUSED),
    )
  }
  const save = (path: string): void => {
    if (!path.trim()) return w.say('error', `Write the full path of the folder, for example ${exampleFolder('my-project')}.`)
    // the folder that was just taken away comes back with what the teams could do in it
    apply(() => saveWorkdir(path, was?.path === path.trim() ? was.access : undefined), 'Saved. The next message in any chat can read this folder.', null)
  }
  const useNone = (d: Workdir): void => {
    setWas(d)
    apply(clearWorkdir, 'The teams see none of your files now. The path is still in the box.', d.path)
  }
  const choose = async (): Promise<void> => {
    const picked: unknown = await bridge?.chooseFolder?.().catch(() => null)
    if (typeof picked === 'string' && picked.trim()) {
      setTyped(picked.trim())
      save(picked)
    }
  }
  const problem = problemOf(w.note)
  return (
    <SettingsFrame on="Working folder" {...headOf(res.state, 'The working folder could not be read.', headline)}>
      <Ready state={res.state} what="the working folder">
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
                <input className="k-in" type="text" spellCheck={false} autoComplete="off" maxLength={1024} aria-label="Path of the folder" aria-invalid={problem ? true : undefined} placeholder={exampleFolder('my-project')} value={value} onChange={(e) => setTyped(e.target.value)} />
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
                  <Button look="ghost" disabled={w.busy} onClick={() => useNone(d)}>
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
            <ProjectFolders />
            <Inside d={d} />
          </>
        )}
      </Ready>
      <Said note={w.note} />
    </SettingsFrame>
  )
}
