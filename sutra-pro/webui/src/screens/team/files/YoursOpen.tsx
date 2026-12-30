import type { ReactElement } from 'react'
import { fetchFileContent } from '../../../api/projectContext'
import type { CtxFile } from '../../../api/projectContext'
import { TextBody } from '../../../components/ui/FileBody'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { fileKind } from '../../../lib/files'
import { when } from '../../../lib/when'
import { useRun } from '../RunContext'
import { useRead } from '../../../hooks/useRead'
import { Viewer } from './FileOpen'

/** A file that came from you, as the team reads it. */
export function YoursOpen({ file }: { file: CtxFile }): ReactElement {
  const { deptId } = useRun()
  const text = !file.referenceOnly
  const { read, again } = useRead(() => (text ? fetchFileContent(deptId, file.id) : Promise.resolve(null)), file.id)
  const kind = fileKind(file.name)
  const given = when(file.addedAt)
  return (
    <Viewer name={file.name} by={[given ? `from you, ${given}` : 'from you', file.enabled ? '' : 'the team does not read it now'].filter(Boolean).join(', ')}>
      {!text ? (
        <Nothing title="The team keeps this file and does not read it" text="Only text can be read and shown here." />
      ) : read.status === 'loading' ? (
        <Waiting rows={8} label="Opening" />
      ) : read.status === 'failed' || !read.data ? (
        <Failed title="This file could not be read" error={read.status === 'failed' ? read.error : undefined} onRetry={again} />
      ) : (
        <>
          {read.data.truncated && <p className="k-t13 k-m rf-said">This is only its beginning: the file is too long to show whole.</p>}
          <TextBody kind={kind === 'frame' ? 'code' : kind === 'image' || kind === 'download' ? 'text' : kind} text={read.data.text} file={file.name} complete={!read.data.truncated} />
        </>
      )}
    </Viewer>
  )
}
