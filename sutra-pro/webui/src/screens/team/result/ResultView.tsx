import { useState } from 'react'
import type { ReactElement } from 'react'
import { Icon } from '../../../components/ui/Icon'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { ListRow } from '../../../components/ui/lists'
import { fileKind } from '../../../lib/files'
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
  if (failed) return <div className="run-one"><Failed title="The result could not be read" text="The app did not answer." onRetry={again} /></div>
  if (!result) return <div className="run-one"><Waiting rows={8} label="Loading the result" /></div>
  if (checked) return <Checked back={result.kind === 'file' && fileKind(result.file.file) === 'frame' ? 'Back to the page' : 'Back to the result'} onBack={() => setChecked(false)} />
  if (result.kind === 'send') return <Outbox box={result.box} />
  if (result.kind === 'program') return <ProgramResult runs={result.runs} onChecked={onChecked} />
  if (result.kind === 'file') return <FileResult key={result.file.file} file={result.file} files={result.files} onChecked={onChecked} />
  return <Several files={result.kind === 'files' ? result.files.deliverables : []} onChecked={onChecked} />
}

/** Several files, and none of them is the main one: each opens on the Files tab. */
function Several({ files, onChecked }: { files: ReadonlyArray<{ file: string; name: string }>; onChecked: () => void }): ReactElement {
  const { go } = useRun()
  return (
    <div className="rr rr-paper">
      <section aria-label="What the team made">
        {files.length === 0 ? (
          <Nothing left title="This run made no files" text="What it found out stands in the chat." />
        ) : (
          files.map((f) => <ListRow key={f.file} sign={<Icon name={fileKind(f.file) === 'image' ? 'image' : 'file'} size={16} />} head={f.name} sub={f.name === f.file ? undefined : f.file} onOpen={() => go({ tab: 'files', file: f.file })} />)
        )}
      </section>
      <Beside acts={null} onChecked={onChecked} />
    </div>
  )
}
