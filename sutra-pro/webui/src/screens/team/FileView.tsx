import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import type { Receipt } from '../../api/teamDocs'
import { fetchFileText, fileFrameSrc, fileSrc } from '../../api/teamResult'
import type { DocRow, RunFile } from '../../api/teamResult'
import { DocBar } from '../../components/ui/DocBar'
import { FileImage, TextBody } from '../../components/ui/FileBody'
import { OpenInApp } from '../../components/ui/OpenInApp'
import { docMeta, metaLine } from './docMeta'
import { DocStrip } from './DocStrip'
import { useDocRecord, useReceipts } from './useDocData'
import { PageFrame } from '../../components/ui/PageFrame'
import { baseName, fileKind } from '../../lib/files'
import { WORDS } from './result'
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

/** The badge on the bar: the document's tag (PRD, HLD), else the file's own extension. */
export function badgeOf(file: string, doc: DocRow | null): string {
  const ext = /\.([A-Za-z0-9]+)$/.exec(baseName(file))?.[1] ?? ''
  return (doc?.tag || ext || 'file').toUpperCase().slice(0, 5)
}

/** One file of the run, in the viewer for its kind: a built page in a SANDBOXED frame (`sandbox=""`: an opaque origin that runs nothing
 *  and cannot read the app; the only thing a frame is for), a picture as an `<img>` of its bytes (`FileImage`, an SVG included: it runs no
 *  script), text, code, a table, JSON and Markdown in the app, anything else with a Download link. The file is named by the run's own list;
 *  the server serves nothing else.
 *
 *  Over the file: the bar (its kind, name, the steps that made it, whether its checks passed, the version switch when the run kept earlier
 *  versions, Open in default app (the desktop app only), Download) and a line of meta (version, when, who wrote it, who checked it), and, when the run recorded a test run, the strip of
 *  tests, makers and fixes. All of it is read from the run's records; whatever the run did not record is not drawn. */
export function FileView({
  dept,
  run,
  file,
  row = null,
  doc = null,
  deliverable = false,
  onBack,
  onTests,
  receipts: given,
}: {
  dept: string
  run: string | undefined
  file: string
  /** The file's own row of `GET /api/artifacts` (its name, version, time and the workflows that made it). */
  row?: RunFile | null
  /** Its row of the Documents group, which names the copies the run kept. */
  doc?: DocRow | null
  /** True for a row of the deliverables (a record has no record of its own). */
  deliverable?: boolean
  onBack?: () => void
  /** Opens the Tests view (the Files tab has one). */
  onTests?: () => void
  /** The run's check receipts, when the caller has read them already (the Files tab); else this reads them. */
  receipts?: readonly Receipt[] | null
}): ReactElement {
  const [picked, setPicked] = useState<string | null>(null)
  const shown = picked ?? file
  const kind = fileKind(shown)
  const read = useFileText(dept, shown, run, kind !== 'frame' && kind !== 'image' && kind !== 'download')
  const record = useDocRecord(dept, deliverable && row ? row.name : null, run)
  const own = useReceipts(dept, run, given === undefined)
  const receipts = given === undefined ? own : given
  const meta = docMeta(row, doc, record, receipts)
  const copy = meta.copies.find((c) => c.file === shown) ?? null
  const earlier = copy !== null && !copy.current
  const line = earlier ? `Version ${copy.n}, an earlier version` : metaLine(meta, copy?.n ?? meta.version)
  return (
    <div className="tr-file">
      <DocBar
        badge={badgeOf(shown, doc)}
        name={baseName(shown)}
        nameTitle={shown}
        provenance={meta.steps.length ? meta.steps.map((s) => s.id).join(', ') : undefined}
        chip={earlier ? null : meta.chip}
        versions={meta.copies.map((c) => ({ value: c.file, label: c.text }))}
        version={copy?.file ?? shown}
        onVersion={(f) => setPicked(f === file ? null : f)}
        before={
          onBack && (
            <button type="button" className="team-link tr-back" onClick={onBack}>
              All files
            </button>
          )
        }
        actions={
          <>
            <OpenInApp dept={dept} file={shown} run={run} />
            <a className="btn ghost" href={fileSrc(dept, shown, run)} download={baseName(shown)}>
              Download
            </a>
          </>
        }
        meta={line}
      />
      {!earlier && <DocStrip meta={meta} onTests={onTests} />}
      {kind === 'frame' ? (
        <PageFrame title={baseName(shown)} src={fileFrameSrc(dept, shown, run)} />
      ) : kind === 'image' ? (
        <FileImage src={fileSrc(dept, shown, run)} file={shown} alt={baseName(shown)} />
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
        <TextBody kind={kind} text={read.text} file={shown} />
      )}
    </div>
  )
}
