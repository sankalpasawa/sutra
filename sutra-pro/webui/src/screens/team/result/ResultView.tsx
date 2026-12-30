import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { RunFile } from '../../../api/teamResult'
import { Icon } from '../../../components/ui/Icon'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { ListRow } from '../../../components/ui/lists'
import { baseName, fileKind } from '../../../lib/files'
import { useRun } from '../RunContext'
import { Beside } from './Asked'
import { Checked } from './Checked'
import { FileResult } from './FileResult'
import { Outbox } from './Outbox'
import { ProgramResult } from './ProgramResult'
import { useResult } from './useResult'
import '../../../styles/run-result.css'

/** The Result tab: what the run came to, in the shape of what it is, and how it was checked. */
export function ResultView(): ReactElement {
  const { result, failed, again } = useResult()
  const [checked, setChecked] = useState(false)
  const onChecked = (): void => setChecked(true)
  // "Back" goes away with what it closes: the focus goes to the button that had opened it
  const was = useRef(false)
  useEffect(() => {
    if (was.current && !checked) document.querySelector<HTMLElement>('.rv-how')?.focus()
    was.current = checked
  }, [checked])
  if (failed) return <div className="run-one"><Failed title="The result could not be read" error={failed.error} onRetry={again} /></div>
  if (!result) return <div className="run-one"><Waiting rows={8} label="Loading the result" /></div>
  if (checked) return <Checked back={result.kind === 'file' && fileKind(result.file.file) === 'frame' ? 'Back to the page' : 'Back to the result'} onBack={() => setChecked(false)} />
  if (result.kind === 'send') return <Outbox box={result.box} />
  if (result.kind === 'program') return <ProgramResult runs={result.runs} onChecked={onChecked} />
  if (result.kind === 'file') return <FileResult key={result.file.file} file={result.file} files={result.files} onChecked={onChecked} others={result.others.length > 0 && <Several files={result.others} label="The other files" />} />
  return (
    <div className="rv rv-paper">
      {result.files.length === 0 ? (
        <section aria-label="What the team made">
          <Nothing left title="This run made no files" text="What it found out stands in the chat." />
        </section>
      ) : (
        <Several files={result.files} label="What the team made" />
      )}
      <Beside acts={null} onChecked={onChecked} />
    </div>
  )
}

/** Files beside each other, each by its own name first, then its folder and what the team calls it. Each opens on the Files tab. */
function Several({ files, label }: { files: readonly RunFile[]; label: string }): ReactElement {
  const { go, state } = useRun()
  return (
    <section aria-label={label} className="rv-files">
      {files.map((f) => {
        const own = baseName(f.file), folder = f.file.slice(0, -own.length - 1)
        return <ListRow key={f.file} sign={<Icon name={fileKind(f.file) === 'image' ? 'image' : 'file'} size={16} />} head={own} sub={[folder && `in ${folder}`, f.name !== f.file && f.name !== own ? f.name : '', state.folderChanged?.files.includes(f.file) ? 'you changed it since' : ''].filter(Boolean).join(', ') || undefined} onOpen={() => go({ tab: 'files', file: f.file })} />
      })}
    </section>
  )
}
