import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchFileText, fileFrameSrc, fileSrc } from '../../api/teamResult'
import { FileImage, TextBody } from '../../components/ui/FileBody'
import { PageFrame } from '../../components/ui/PageFrame'
import { baseName, fileKind, WORDS } from './result'
import '../../styles/team-result.css'

type Read = { status: 'loading' } | { status: 'ready'; text: string } | { status: 'failed' }

/** One file's text from `/api/artifact`, read when `enabled`. */
function useFileText(dept: string, file: string, run: string | undefined, enabled: boolean): Read {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  useEffect(() => {
    if (!enabled) return
    let alive = true
    setRead({ status: 'loading' })
    fetchFileText(dept, file, run).then(
      (text) => alive && setRead({ status: 'ready', text }),
      () => alive && setRead({ status: 'failed' }),
    )
    return () => {
      alive = false
    }
  }, [dept, file, run, enabled])
  return read
}

/** One file of the run, in the viewer for its kind: a built page in a SANDBOXED frame (`sandbox=""`: an opaque origin that runs nothing
 *  and cannot read the app; the only thing a frame is for), a picture as an `<img>` of its bytes (`FileImage`, an SVG included: it runs no
 *  script), text, code, a table, JSON and Markdown in the app, anything else with a Download link. The file is named by the run's own list;
 *  the server serves nothing else. */
export function FileView({ dept, run, file, onBack }: { dept: string; run: string | undefined; file: string; onBack?: () => void }): ReactElement {
  const kind = fileKind(file)
  const read = useFileText(dept, file, run, kind !== 'frame' && kind !== 'image' && kind !== 'download')
  return (
    <div className="tr-file">
      <div className="tr-file-head">
        {onBack && (
          <button type="button" className="team-link tr-back" onClick={onBack}>
            All files
          </button>
        )}
        <b className="tr-file-path team-mono trunc" title={file}>
          {file}
        </b>
        <a className="btn ghost" href={fileSrc(dept, file, run)} download={baseName(file)}>
          Download
        </a>
      </div>
      {kind === 'frame' ? (
        <PageFrame title={baseName(file)} src={fileFrameSrc(dept, file, run)} />
      ) : kind === 'image' ? (
        <FileImage src={fileSrc(dept, file, run)} file={file} alt={baseName(file)} />
      ) : kind === 'download' ? (
        <p className="team-none">{WORDS.noPreview}</p>
      ) : read.status === 'loading' ? (
        <p className="team-none" role="status">
          {WORDS.opening}
        </p>
      ) : read.status === 'failed' ? (
        <p className="team-none" role="alert">
          {WORDS.cantShow}
        </p>
      ) : (
        <TextBody kind={kind} text={read.text} file={file} />
      )}
    </div>
  )
}
