import { useCallback, useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { PAGE_SLACK, RESULT_CHUNK, RESULT_PAGE, fetchRunOutputResult, resultDownloadHref, resultFrameSrc, resultPictureSrc } from '../../../api/teamResult'
import type { MainResult, RunRecord } from '../../../api/teamResult'
import { Button } from '../../../components/ui/Button'
import { FileImage, TextBody } from '../../../components/ui/FileBody'
import { PageFrame } from '../../../components/ui/PageFrame'
import { Pager } from '../../../components/ui/Pager'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { usePagedList, useRequestSequence } from '../../../hooks/usePagedList'
import { baseName } from '../../../lib/files'
import { useRun } from '../RunContext'
import { copyKind, cutAt, pageSpan } from './record'
import type { CopyKind } from './record'

/** What a program made, from the copy that the run kept of it, in the viewer for its kind: a page in the sandboxed frame, a picture as a picture, a table
 *  read whole, any other text one part at a time. */
export function Copied({ rec }: { rec: RunRecord }): ReactElement {
  const { deptId, run } = useRun()
  const main = rec.main, kind = copyKind(main)
  if (!main || kind === 'none')
    return main && !main.copied ? <Nothing left title="It is too large to show here" text="It has more than 5 MB. You find it in the folder." /> : <Nothing left title="This kind of file does not open here" text="Open it on your computer, or show it in its folder." />
  const name = baseName(main.path)
  if (kind === 'page') return <PageFrame title={name} src={resultFrameSrc(deptId, rec.receipt, run)} />
  // a drawing is text on the server and comes from the download route; a picture is served as it is
  if (kind === 'drawing') return <FileImage src={resultDownloadHref(deptId, rec.receipt, run)} file={main.path} alt={name} />
  if (kind === 'picture') return <FileImage src={resultPictureSrc(deptId, rec.receipt, run)} file={main.path} alt={name} />
  if (kind === 'table') return <CopiedTable dept={deptId} run={run} rec={rec} />
  return <CopiedText dept={deptId} run={run} rec={rec} kind={kind} />
}

interface PartRead {
  /** The text of the page last read ('' until the first answer). */
  text: string
  loading: boolean
  failed: boolean
  error?: unknown
}

const NO_PART: PartRead = { text: '', loading: true, failed: false }

/** One page of the copied text result (`GET /api/run-output/result`): bytes `[from, to)` and the slack the engine needs to hand over a character that straddles the end,
 *  cut to the page by `cutAt`. The page already on screen stays while the next is read. `size` is what the copy says it is (redaction can make it differ from the record's):
 *  `onSize` is told when it differs, so the pages are laid out again on the truth. `again` re-reads the same page. */
function usePart(dept: string, id: string, run: string | undefined, span: { from: number; to: number }, onSize: (n: number) => void, again: number): PartRead {
  const [read, setRead] = useState<PartRead>(NO_PART)
  const { begin } = useRequestSequence()
  const { from, to } = span
  useEffect(() => {
    const current = begin()
    setRead((r) => ({ ...r, loading: true, failed: false }))
    fetchRunOutputResult(dept, id, from, to - from + PAGE_SLACK, run).then(
      (got) => {
        if (!current()) return
        setRead({ text: cutAt(got.text, got.next, to), loading: false, failed: false })
        if (got.size > 0) onSize(got.size)
      },
      (error: unknown) => {
        if (current()) setRead((r) => ({ ...r, loading: false, failed: true, error }))
      },
    )
  }, [dept, id, run, from, to, begin, onSize, again])
  return read
}

/** A text one numbered part at a time: a part takes the place of the one before it. A log opens on its last part, which is a whole one, so its end is read
 *  first. The pager stands over the text, so it stays under the pointer while the text changes. */
function CopiedText({ dept, run, rec, kind }: { dept: string; run: string | undefined; rec: RunRecord; kind: CopyKind }): ReactElement {
  const main = rec.main as MainResult
  const tail = kind === 'log'
  const [size, setSize] = useState(main.size)
  const list = usePagedList({ total: size, defaultSize: RESULT_PAGE, mode: 'state', startAt: tail ? 'last' : undefined })
  const span = pageSpan(size, list.page, RESULT_PAGE, tail)
  const [again, setAgain] = useState(0)
  const onSize = useCallback((n: number) => setSize((was) => (was === n ? was : n)), [])
  const read = usePart(dept, rec.receipt, run, span, onSize, again)
  if (read.failed && !read.text) return <Failed title="The result could not be read" text="The file itself is in the folder." error={read.error} onRetry={() => setAgain((n) => n + 1)} />
  if (read.loading && !read.text) return <Waiting rows={8} label="Opening the result" />
  // the count is of this part's bytes: the parts of a log are laid out from its end
  const shown = { ...list, first: span.from + 1, last: span.to }
  const many = span.pages > 1
  return (
    <>
      <Pager list={shown} label="Result" unit="bytes" busy={read.loading} />
      {many && <p className="k-t13 k-m">The parts are cut by size, so a line can go on in the next one.</p>}
      <TextBody key={kind === 'markdown' ? 'doc' : list.page} kind={kind === 'markdown' || kind === 'json' ? kind : 'text'} text={read.text} file={main.path} complete={!many} />
      {read.failed && (
        <p role="alert" className="k-row">
          This part could not be read.
          <Button small onClick={() => setAgain((n) => n + 1)}>
            Try again
          </Button>
        </p>
      )}
    </>
  )
}

/** The most parts one table is read in: the engine copies at most 5 MB and answers 256 KB a part, so 20; a runaway answer stops here. */
const TABLE_PARTS = 24

interface TableRead {
  text: string
  /** The whole file has been read. */
  done: boolean
  failed: boolean
  error?: unknown
}

/** A CSV / TSV is read part after part, from where each ended (`next`), into one text, so its header and every row are whole; the rows are then paged by the table's
 *  own pager (`TableBody`: 50 a page). The first rows show as soon as the first part is here. */
function useTable(dept: string, id: string, run: string | undefined): TableRead {
  const [read, setRead] = useState<TableRead>({ text: '', done: false, failed: false })
  useEffect(() => {
    let alive = true
    setRead({ text: '', done: false, failed: false })
    void (async () => {
      let offset = 0
      let text = ''
      for (let part = 0; part < TABLE_PARTS; part += 1) {
        let got
        try {
          got = await fetchRunOutputResult(dept, id, offset, RESULT_CHUNK, run)
        } catch (error) {
          if (alive) setRead({ text, done: false, failed: true, error })
          return
        }
        if (!alive) return
        text += got.text
        if (got.eof) {
          setRead({ text, done: true, failed: false })
          return
        }
        if (got.next <= offset) break // a part that does not move on: what is read is all there will be, and it is not the whole file
        setRead({ text, done: false, failed: false })
        offset = got.next
      }
      if (alive) setRead({ text, done: false, failed: true })
    })()
    return () => {
      alive = false
    }
  }, [dept, id, run])
  return read
}

function CopiedTable({ dept, run, rec }: { dept: string; run: string | undefined; rec: RunRecord }): ReactElement {
  const read = useTable(dept, rec.receipt, run)
  if (read.failed && !read.text) return <Failed title="The table could not be read" text="The file itself is in the folder." error={read.error} />
  if (!read.text && !read.done) return <Waiting rows={8} label="Opening the table" />
  return (
    <>
      <TextBody kind="table" text={read.text} file={(rec.main as MainResult).path} complete={read.done} />
      {!read.done && <p className="k-t13 k-m" role="status">{read.failed ? 'The rest of the table could not be read. The whole file is in the folder.' : 'Reading the rest of the table…'}</p>}
    </>
  )
}
