import type { ReactElement, ReactNode } from 'react'
import { showArtifactInFolder } from '../../../api/catalog'
import { ApiError } from '../../../api/client'
import { fetchFileText, fileFrameSrc, fileSrc } from '../../../api/teamResult'
import type { FileList, RunFile } from '../../../api/teamResult'
import { fileHref } from '../../../api/teamRun'
import { Button } from '../../../components/ui/Button'
import { FileImage, TextBody } from '../../../components/ui/FileBody'
import { Icon } from '../../../components/ui/Icon'
import { PageFrame } from '../../../components/ui/PageFrame'
import { PrintOnly } from '../../../components/ui/PrintOnly'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { useSaid } from '../../../components/ui/useSaid'
import { baseName, extOf, fileKind, hasScripts } from '../../../lib/files'
import { useRun } from '../RunContext'
import { useRead } from '../../../hooks/useRead'
import { Beside } from './Asked'

/** The result is one file: a page in its frame, a paper to read, a table, a picture. What can be done with it stands beside it, and under it the `others`
 *  that belong to it. */
export function FileResult({ file, files, others, onChecked }: { file: RunFile; files: FileList; others: ReactNode; onChecked: () => void }): ReactElement {
  const { deptId, run, state, go } = useRun()
  const { said, say } = useSaid()
  const kind = fileKind(file.file), isText = kind !== 'frame' && kind !== 'image' && kind !== 'download'
  const { read, again } = useRead(() => (isText || kind === 'frame' ? fetchFileText(deptId, file.file, run) : Promise.resolve('')), file.file)
  const stem = file.file.replace(/\.[^.]+$/, '')
  const table = kind === 'table' ? undefined : [...files.deliverables, ...files.records].find((f) => fileKind(f.file) === 'table' && f.file.replace(/\.[^.]+$/, '') === stem)
  const word = state.files.find((f) => extOf(f) === 'docx' && f.replace(/\.docx$/i, '') === stem)
  const openFolder = async (): Promise<void> => {
    const answer = await showArtifactInFolder(deptId, file.file, run ?? state.runId).catch(() => ({ ok: false, error: '' }))
    if (!answer.ok) say(answer.error || 'The computer could not open the folder.')
  }
  const folder = (
    <Button icon="folder" onClick={() => void openFolder()}>
      Open the folder
    </Button>
  )

  const yours = state.folderChanged?.files.includes(file.file) && (
    <p className="k-t13 k-m rr-yours">
      You changed this file since. This is the team’s.{' '}
      <button type="button" className="k-lk blue" onClick={() => go({ tab: 'files', file: file.file, at: 'changes' })}>
        See the changes
      </button>
    </p>
  )

  if (kind === 'frame') {
    // the server answers the page with its own styles, scripts and pictures in it, so it is whole in the browser and as one saved file
    const href = fileFrameSrc(deptId, file.file, run)
    return (
      <div className="rr rr-page">
        {said}
        <div className="rr-main">
          {yours}
          <PageFrame
            title={file.name}
            src={href}
            scripted={read.status === 'ready' && hasScripts(read.data)}
            bar="on this computer only"
            tools={
              <a className="iconbtn" href={href} target="_blank" rel="noopener noreferrer" aria-label="Open it in the browser" title="Open it in the browser">
                <Icon name="expand" size={16} />
              </a>
            }
          />
          {others}
        </div>
        <Beside
          onChecked={onChecked}
          acts={
            <>
              <a className="btn primary" href={href} target="_blank" rel="noopener noreferrer">
                <Icon name="open" size={14} />
                Open the page
              </a>
              <Save href={href} name={baseName(file.file)}>
                Download
              </Save>
              {folder}
            </>
          }
        />
      </div>
    )
  }
  const text = read.status === 'ready' ? read.data : ''
  return (
    <div className="rr rr-paper">
      {said}
      <article aria-label={baseName(file.file)}>
        {yours}
        {kind === 'image' ? (
          <FileImage src={fileSrc(deptId, file.file, run)} file={file.file} alt={file.name} />
        ) : !isText ? (
          <Nothing left title={baseName(file.file)} text="This kind of file does not open here. Download it, or open its folder." />
        ) : read.status === 'loading' ? (
          <Waiting rows={8} label="Opening the result" />
        ) : read.status === 'failed' ? (
          <Failed left title="The result could not be read" text={read.error instanceof ApiError && read.error.status === 404 ? 'It may be larger than 2 MB. You find it in the folder.' : undefined} error={read.error} onRetry={again} />
        ) : (
          <TextBody kind={kind as 'text'} text={text} file={file.file} />
        )}
        {others}
      </article>
      <Beside
        onChecked={onChecked}
        acts={
          <>
            {kind === 'markdown' ? (
              <Button look="primary" icon="file" disabled={!text} onClick={() => window.print()}>
                Print
              </Button>
            ) : (
              <Save href={fileSrc(deptId, file.file, run)} name={baseName(file.file)} primary>
                Download
              </Save>
            )}
            {table && (
              <Button icon="table" onClick={() => go({ tab: 'files', file: table.file })}>
                Open as a table
              </Button>
            )}
            {word && <Save href={fileHref(deptId, word, run)}>Save as a Word file</Save>}
            {kind === 'markdown' && (
              <Save href={fileSrc(deptId, file.file, run)} name={baseName(file.file)}>
                Save the text
              </Save>
            )}
            {folder}
          </>
        }
      />
      {kind === 'markdown' && <PrintOnly text={text} />}
    </div>
  )
}

const Save = ({ href, name, primary, children }: { href: string; name?: string; primary?: boolean; children: ReactNode }): ReactElement => (
  <a className={`btn${primary ? ' primary' : ''}`} href={href} download={name ?? ''}>
    <Icon name="download" size={14} />
    {children}
  </a>
)
