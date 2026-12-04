import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import {
  WORKDIR_REFUSED,
  clearWorkdir,
  failureWords,
  previewWords,
  saveWorkdir,
  saveWorkdirAccess,
  workdirStatus,
} from '../../api/settings'
import type { Access, Workdir } from '../../api/settings'
import { useWorkdir, useWriter } from '../../hooks/useSettings'
import { Group, LoadState, WriteLine } from './parts'

const ACCESS: Array<[Access, string]> = [
  ['edit', 'Read and change files'],
  ['read', 'Read only'],
]

/** The desktop app's preload bridges the system folder dialog as window.sutraDesktop.chooseFolder (desktop/src/preload.js);
 *  in a plain browser the text field is all there is. */
interface DesktopBridge {
  chooseFolder?: () => Promise<unknown>
}
const folderBridge = (): DesktopBridge | null => {
  const b = (window as unknown as { sutraDesktop?: DesktopBridge }).sutraDesktop
  return b && typeof b.chooseFolder === 'function' ? b : null
}

/** Working folder: the one folder of the owner's files a team works in, like a Claude session, and what it may do there.
 *  GET, PUT {path} | {access} and DELETE /api/connectors/workdir; the folder is checked by the server before it is kept. */
export function WorkdirGroup(): ReactElement {
  const res = useWorkdir()
  const w = useWriter()
  const data = res.state.status === 'ready' ? res.state.data : null
  const stored = data?.path ?? ''
  const [value, setValue] = useState(stored)
  const bridge = folderBridge()

  // the field shows what is stored after every read and every save
  useEffect(() => {
    setValue(stored)
  }, [stored])

  const apply = (op: () => Promise<Workdir>, said: string): void => {
    void w.run(
      op,
      (d) => {
        res.replace(d)
        setValue(d.path)
        return said
      },
      (err) => failureWords(err, 'That did not work. Try again.', WORKDIR_REFUSED),
    )
  }
  const save = (path: string): void => {
    if (!path.trim()) {
      w.say('error', 'Write the full path of the folder, for example ~/Documents/my-project.')
      return
    }
    apply(() => saveWorkdir(path), 'Saved. The next message in any chat can read this folder.')
  }
  const choose = async (): Promise<void> => {
    let picked: unknown = null
    try {
      picked = await bridge?.chooseFolder?.()
    } catch {
      picked = null // the dialog failed: the text field is still there
    }
    if (typeof picked === 'string' && picked.trim()) {
      setValue(picked.trim())
      save(picked.trim())
    }
  }

  const status = data ? workdirStatus(data) : null
  return (
    <Group
      id="workdir"
      title="Working folder"
      lede="Teams you tell to work on a project work in this folder like a Claude session: they read its files, follow its CLAUDE.md and, if you allow it, change files. They never run commands other than git status, diff, log and show, and never leave the folder."
    >
      <p className="sg-hint sg-gap">
        What the model reads here goes to your own Claude or Codex, like any message you type. Sutra Pro’s scrub covers what Sutra Pro
        sends, not the contents of your files.
      </p>
      <LoadState state={res.state} what="the working folder" onRetry={() => void res.reload()} />
      {data && status && (
        <>
          <p className={`sg-wd-status ${status.state}`}>{status.text}</p>
          <div className="sg-row">
            <label className="sg-label" htmlFor="sg-wd-path">
              Folder
            </label>
            <input
              id="sg-wd-path"
              className="sg-input sg-grow sg-mono"
              type="text"
              spellCheck={false}
              autoComplete="off"
              maxLength={1024}
              placeholder="~/Documents/my-project"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  save(value)
                }
              }}
            />
            {bridge && (
              <button type="button" className="btn ghost sg-btn" disabled={w.busy} onClick={() => void choose()}>
                Choose folder…
              </button>
            )}
            <button type="button" className="btn primary sg-btn" disabled={w.busy} onClick={() => save(value)}>
              Save
            </button>
            <button
              type="button"
              className="btn ghost sg-btn"
              disabled={w.busy || !data.path}
              onClick={() => apply(clearWorkdir, 'Cleared. Chats go back to a private empty folder.')}
            >
              Clear
            </button>
          </div>
          <p className="sg-hint">Write the full path, for example ~/Documents/my-project. A leading ~ is your home folder.</p>
          <WriteLine note={w.note} />

          {data.path && (
            <div className="sg-row sg-gap">
              <span className="sg-label" id="sg-wd-access">
                Access
              </span>
              <div className="set-seg" role="group" aria-labelledby="sg-wd-access">
                {ACCESS.map(([choice, label]) => (
                  <button
                    key={choice}
                    type="button"
                    className={`set-seg-btn ${data.access === choice ? 'on' : ''}`}
                    aria-pressed={data.access === choice}
                    disabled={w.busy}
                    onClick={() => {
                      if (data.access === choice) return
                      apply(
                        () => saveWorkdirAccess(choice),
                        choice === 'read' ? 'Saved. Teams only read this folder.' : 'Saved. Teams may change files in this folder.',
                      )
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="sg-hint">Read and change files lets a team create and edit files here; Read only lets it look and nothing more.</span>
            </div>
          )}
          {data.instructions && <p className="sg-hint">The team follows this folder’s {data.instructions}.</p>}

          <h3 className="sg-sub">What the model can see</h3>
          {data.path && data.usable && data.preview ? (
            data.preview.readable ? (
              <>
                {data.preview.entries.length > 0 && (
                  <ul className="sg-tree" aria-label="What the model can see">
                    {data.preview.entries.map((e) => (
                      <li key={`${e.dir ? 'd' : 'f'}:${e.name}`} className={e.dir ? 'dir' : ''}>
                        {e.name}
                        {e.dir ? '/' : ''}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="sg-hint">{previewWords(data.preview)}</p>
              </>
            ) : (
              <p className="sg-hint sg-err-text">This folder cannot be listed.</p>
            )
          ) : (
            <p className="sg-hint">Nothing yet: choose a folder and its top level appears here. Names only, never file contents.</p>
          )}
        </>
      )}
    </Group>
  )
}
