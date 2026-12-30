import { useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { addFile, fileToBase64, patchFile, removeAllFiles, removeFile } from '../../../api/projectContext'
import type { CtxFile, FilesView } from '../../../api/projectContext'
import { Button } from '../../../components/ui/Button'
import { Confirm } from '../../../components/ui/Dialog'
import { Menu } from '../../../components/ui/Menu'
import { Title } from '../../../components/ui/lists'
import { day } from '../../../lib/when'
import { KnownRow } from './KnownRow'
import type { TakeOut } from './useTakeOut'

const failed = (err: unknown): string => (err instanceof Error && err.message ? err.message : 'That did not work. Try again.')

/** 12,400 bytes as "12 KB". */
export function sizeWords(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const says = (f: CtxFile): string => [sizeWords(f.size), day(f.addedAt), f.referenceOnly ? 'only its name goes along' : '', f.enabled ? '' : 'switched off'].filter(Boolean).join(', ')

/** Your files: add some or a whole folder, rename, take out, and switch off without taking out. */
export function KnowsFiles({ deptId, files, out, reload, onShow, shown }: { deptId: string; files: FilesView; out: TakeOut; reload: () => void; onShow: (f: CtxFile | null) => void; shown: string }): ReactElement {
  const pick = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [error, setError] = useState('')
  const list = files.files.filter((f) => !out.gone.has(f.id))
  const refused = files.files.some((f) => f.id === out.refused?.key) ? out.refused?.why : ''

  async function run(act: () => Promise<unknown>): Promise<boolean> {
    setBusy(true)
    setError('')
    try {
      await act()
      reload()
      return true
    } catch (err) {
      setError(failed(err))
      return false
    } finally {
      setBusy(false)
    }
  }
  async function add(picked: FileList | null): Promise<void> {
    // a folder's hidden files (".git/...") are not what someone means by "my files"
    const chosen = Array.from(picked ?? []).filter((f) => !(f.webkitRelativePath || f.name).split('/').some((part) => part.startsWith('.')))
    if (chosen.length === 0) return
    setBusy(true)
    setError('')
    // the same file again, or one of the same name, would meet the one that is still there
    await out.settle()
    const wrong: string[] = []
    for (const f of chosen) {
      try {
        await addFile(deptId, { name: f.name, contentB64: await fileToBase64(f) })
      } catch (err) {
        wrong.push(`${f.name}: ${failed(err)}`)
      }
    }
    setBusy(false)
    if (wrong.length) setError(wrong.length > 3 ? `${wrong.slice(0, 3).join(' ')} And ${wrong.length - 3} more could not be added.` : wrong.join(' '))
    reload()
  }

  return (
    <section aria-label="Your files">
      <Title
        n={list.length || undefined}
        end={
          <Menu
            label="Add files"
            width={230}
            items={[
              { label: 'Some files…', icon: 'file', onPick: () => pick.current?.click() },
              { label: 'A whole folder…', icon: 'folder', onPick: () => folder.current?.click() },
              list.length > 0 && '-',
              list.length > 0 && { label: 'Take all files out…', icon: 'trash', bad: true, onPick: () => setClearing(true) },
            ]}
            trigger={(p) => (
              <Button small icon="plus" disabled={busy} {...p}>
                Add
              </Button>
            )}
          />
        }
      >
        Your files
      </Title>
      <input ref={pick} type="file" multiple hidden aria-label="Files to add" onChange={(e) => { void add(e.target.files); e.target.value = '' }} />
      <input ref={folder} type="file" multiple hidden aria-label="A folder to add" {...{ webkitdirectory: '' }} onChange={(e) => { void add(e.target.files); e.target.value = '' }} />
      {(error || refused) && (
        <p className="k-t13 k-bad" role="alert">
          {error || refused}
        </p>
      )}
      {list.length === 0 ? (
        <p className="kn-none">No files yet. Add what every request should start from: a list, a brief, a style guide.</p>
      ) : (
        <ul className="kn-rows">
          {list.map((f) => (
            <KnownRow
              key={f.id}
              text={f.name}
              sub={says(f)}
              on={f.enabled}
              busy={busy}
              edit="Rename"
              remove="Take out"
              max={200}
              open={f.referenceOnly ? undefined : { on: f.id === shown, act: () => onShow(f.id === shown ? null : f) }}
              onSwitch={(on) => void run(() => patchFile(deptId, f.id, { enabled: on }))}
              onText={(name) => run(async () => { await out.settle(); await patchFile(deptId, f.id, { name }) })}
              onRemove={() => {
                out.take({ key: f.id, text: `“${f.name}” is taken out.`, send: () => removeFile(deptId, f.id) })
                if (f.id === shown) onShow(null)
              }}
            />
          ))}
        </ul>
      )}
      {list.length >= files.limits.maxFiles && <p className="k-t13 k-m">{`That is the most it can hold: ${files.limits.maxFiles} files.`}</p>}
      {clearing && (
        <Confirm
          title="Take all files out?"
          text={`The team no longer begins with ${list.length === 1 ? 'this file' : `these ${list.length} files`}. The originals on your computer stay.`}
          yes="Take them out"
          bad
          busy={busy}
          error={error}
          onClose={() => setClearing(false)}
          onYes={() => void run(async () => { await out.settle(); await removeAllFiles(deptId) }).then((ok) => { if (ok) { setClearing(false); onShow(null) } })}
        />
      )}
    </section>
  )
}
