import { useRef } from 'react'
import type { ReactElement } from 'react'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { baseName } from '../../../lib/files'
import { useRun } from '../RunContext'
import { isReady } from '../phase'
import { FileList, QUESTIONS, TESTS, YOURS, listOf } from './FileList'
import { FileOpen } from './FileOpen'
import { QuestionsOpen } from './QuestionsOpen'
import { TestsOpen } from './TestsOpen'
import { YoursOpen } from './YoursOpen'
import { allOf, firstFile, isFolder } from './fileTree'
import { useRunFiles } from './useRunFiles'
import type { RunFiles } from './useRunFiles'
import '../../../styles/run-files.css'

/** The files of a run: the list at the left, and at the right the one that is open, which stands in the address. */
export function FilesView(): ReactElement {
  const { view, go, hands, mapError, map, state } = useRun()
  // the file that opened by itself stays open while the work goes on
  const kept = useRef({ run: '', file: '' })
  const { files, failed, again } = useRunFiles()
  if (failed) return <div className="rf-one"><Failed title="The files could not be read" text="The app did not answer." onRetry={again} /></div>
  if (!files || (!map && !mapError)) return <div className="rf-one"><Waiting rows={8} label="Loading the files" /></div>
  if (kept.current.run !== state.runId || !allOf(files.tree).some((f) => f.path === kept.current.file)) kept.current = { run: state.runId, file: firstFile(files.tree, hands, files.list.deliverables, isReady(state)) }
  const open = view.file || kept.current.file
  return (
    <div className="rf">
      <FileList files={listOf(files)} open={open} onOpen={(file) => go({ file })} />
      <Open key={open} files={files} open={open} />
    </div>
  )
}

/** The open file, or what stands there when there is none. */
export function Open({ files, open }: { files: RunFiles; open: string }): ReactElement {
  const { tree, tests, receipts, questions, yours, docs } = files
  if (open === TESTS && tests) return <TestsOpen tests={tests} />
  if (open === QUESTIONS && questions.length > 0) return <QuestionsOpen questions={questions} />
  const own = yours.find((f) => YOURS + f.id === open)
  if (own) return <YoursOpen file={own} />
  // an older link names a file by its last part only
  const all = allOf(tree)
  const file = all.find((f) => f.path === open) ?? all.find((f) => baseName(f.path) === open)
  if (file) return <FileOpen file={file} doc={docs.find((d) => d.docFile === file.path)} receipts={receipts} roomy={!tree.made.some(isFolder)} />
  return (
    <div className="rf-one">
      {open === '' ? <Nothing title="No files yet" text="Each file stands here as soon as a builder saves it." /> : <Nothing title="This file is not in the run" text="It may have been renamed or left out since." />}
    </div>
  )
}
