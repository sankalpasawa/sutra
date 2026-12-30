import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { fetchAuditScores, resultOf } from '../../../api/auditScores'
import type { AuditScores } from '../../../api/auditScores'
import { showArtifactInFolder } from '../../../api/catalog'
import { ApiError } from '../../../api/client'
import { fixesOf, testsOf } from '../../../api/teamDocs'
import type { Receipt } from '../../../api/teamDocs'
import { fetchFileText, fileFrameSrc, fileSrc } from '../../../api/teamResult'
import type { DocRow } from '../../../api/teamResult'
import { fetchYourFile } from '../../../api/runPanels'
import { fileHref, judgedAs } from '../../../api/teamRun'
import { IconButton } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import { FileImage, TextBody } from '../../../components/ui/FileBody'
import { Mark } from '../../../components/ui/Mark'
import { OpenInApp } from '../../../components/ui/OpenInApp'
import { PageFrame } from '../../../components/ui/PageFrame'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { Seg, Select } from '../../../components/ui/controls'
import { Wf } from '../../../components/ui/lists'
import { useSaid } from '../../../components/ui/useSaid'
import { baseName, extOf, fileKind, hasScripts } from '../../../lib/files'
import { useRun } from '../RunContext'
import { through } from '../map/nest'
import { useRead } from '../../../hooks/useRead'
import { stampOf } from '../side/words'
import { several } from '../../../lib/words'
import { Changes } from './Changes'
import { charterText } from './charter'
import { copiesOf } from './copies'
import { CHARTER } from './fileTree'
import type { TreeFile } from './fileTree'
import { FixRows, TestRows } from './TestRows'
import { makersOf, proofOf } from './proof'

/** One file of the run: its name, who made it, who reads it, whether its checks passed, what can be done with it, and what is in it. */
export function FileOpen({ file, doc, receipts }: { file: TreeFile; doc: DocRow | undefined; receipts: readonly Receipt[] }): ReactElement {
  const { deptId, run, state, nest, view, go } = useRun()
  const copies = copiesOf(doc)
  const [picked, setPicked] = useState(file.path)
  const [mode, setMode] = useState<'read' | 'code' | 'changes' | 'proof'>(file.yours && view.at === 'changes' ? 'changes' : 'read')
  const { said, say } = useSaid()

  const at = copies.findIndex((c) => c.file === picked)
  const older = copies[at + 1]
  const kind = fileKind(picked)
  const isText = kind !== 'frame' && kind !== 'image' && kind !== 'download'
  const page = kind === 'frame', source = isText || page
  const yours = file.yours && picked === file.path && source
  const changes = yours || (source && at >= 0 && older !== undefined)
  // written again while it is open: its own time in the map, and each time that its builder stops for a moment
  const wrote = `${file.by?.flow?.files.find((f) => f.path === file.path)?.t ?? ''}|${state.calls.filter((c) => c.fn === file.by?.id).length}`
  const read = useRead(() => (!source ? Promise.resolve('') : yours ? fetchYourFile(deptId, file.path, run) : fetchFileText(deptId, picked, run)), `${yours}|${wrote}`, picked)
  // a sign that did not come is no reason to keep the file from you
  const judged = useRead(() => (file.by ? fetchAuditScores(deptId, run).then((s) => notMet(s, file.path), () => null) : Promise.resolve(null)), `${file.path}|${stampOf(state)}`).read
  const makers = makersOf(nest, file.path), proof = proofOf(makers)
  const ids = makers.map((n) => n.id), tests = proof && testsOf(receipts, ids), fixes = proof ? fixesOf(receipts, ids) : []
  const word = state.files.find((f) => extOf(f) === 'docx' && f.replace(/\.docx$/i, '') === file.path.replace(/\.[^.]+$/, ''))

  const openFolder = async (): Promise<void> => {
    const answer = await showArtifactInFolder(deptId, picked, run ?? state.runId).catch(() => ({ ok: false, error: '' }))
    if (!answer.ok) say(answer.error || 'The computer could not open it.')
  }
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(read.read.status === 'ready' ? read.read.data : '')
      say('Copied.')
    } catch {
      say('It could not be copied.')
    }
  }

  return (
    <Viewer
      name={file.path === CHARTER ? file.name : baseName(picked)}
      title={picked}
      by={<By file={file} />}
      tools={
        <>
          {proof && (
            // the record of an older run names no single check: the panel of the workflow then says what is known
            <button type="button" className="k-lk rf-proof" aria-pressed={mode === 'proof'} aria-label={proof.words} title={`${proof.words}. See its tests, and what was fixed`} onClick={() => (tests || fixes.length ? setMode(mode === 'proof' ? 'read' : 'proof') : go({ side: 'workflow', of: makers.at(-1)!.id }))}>
              <Mark state={proof.state} size={14} />
              {proof.state !== 'done' && <span>{proof.words}</span>}
            </button>
          )}
          <span className="rf-tools">
          {copies.length > 0 && <Select small label="Version" value={picked} onChange={setPicked} options={copies.map((c) => ({ value: c.file, label: c.label }))} />}
          {(changes || page) && <Seg small label="What to show" value={mode} onChange={setMode} options={[{ value: 'read', label: page ? 'Page' : 'Read' }, ...(page ? [{ value: 'code' as const, label: 'Code' }] : []), ...(changes ? [{ value: 'changes' as const, label: 'Changes' }] : [])]} />}
          <IconButton icon="history" label="Earlier versions" onClick={() => go({ side: 'earlier', of: '' })} />
          {source && <IconButton icon="copy" label="Copy what is in it" onClick={() => void copy()} disabled={read.read.status !== 'ready'} />}
          <OpenInApp dept={deptId} file={picked} run={run} />
          <a className="iconbtn" href={fileSrc(deptId, picked, run)} download={baseName(picked)} aria-label="Download" title="Download">
            <Icon name="download" size={16} />
          </a>
          {word && (
            <a className="btn sm" href={fileHref(deptId, word, run)} download>
              Word file
            </a>
          )}
          <button type="button" className="btn rf-folder" aria-label="Open the folder" title="Open the folder" onClick={() => void openFolder()}>
            <Icon name="folder" size={16} />
            <span>Open the folder</span>
          </button>
          </span>
        </>
      }
    >
      {said}
      {judged.status === 'ready' && judged.data && judged.data.not.length > 0 && (
        <p className="k-t13 k-ask rf-said" title={judged.data.not.map((i) => state.wanted[i - 1] ?? '').join('\n').trim() || undefined}>
          {judged.data.all === 1 ? 'The thing that this file is for is not met.' : `${judged.data.not.length} of the ${judged.data.all} things that this file is for ${judged.data.not.length === 1 ? 'is' : 'are'} not met.`}{' '}
          {state.status !== 'running' && (
            <button type="button" className="k-lk" onClick={() => go({ tab: 'result' })}>
              See what is met
            </button>
          )}
        </p>
      )}
      {mode === 'proof' ? (
        <div className="rf-proofs">
          {tests && (
            <section>
              <h3 className="k-t14 k-b6">Its tests</h3>
              <TestRows tests={tests} />
            </section>
          )}
          {fixes.length > 0 && (
            <section>
              <h3 className="k-t14 k-b6">What was fixed</h3>
              <FixRows fixes={fixes} />
            </section>
          )}
        </div>
      ) : changes && mode === 'changes' ? (
        <Compared key={picked} before={yours ? file.path : older!.file} after={yours ? null : picked} name={file.path} against={yours ? 'what the team saved' : older!.label} />
      ) : page && mode !== 'code' ? (
        <>
          {yours && <p className="k-t13 k-m rf-said">This is the team’s page. Its code is as you changed it.</p>}
          <PageFrame title={baseName(picked)} src={fileFrameSrc(deptId, picked, run)} reload={wrote} scripted={read.read.status === 'ready' && hasScripts(read.read.data)} />
        </>
      ) : kind === 'image' ? (
        <FileImage src={fileSrc(deptId, picked, run)} file={picked} alt={baseName(picked)} />
      ) : kind === 'download' ? (
        <Nothing title="This kind of file does not open here" text="Download it, or open its folder." />
      ) : read.read.status === 'loading' ? (
        <Waiting rows={8} label="Opening" />
      ) : read.read.status === 'failed' ? (
        <Failed title="This file could not be read" text={read.read.error instanceof ApiError && read.read.error.status === 404 ? 'It may be larger than 2 MB, or gone from the run.' : undefined} error={read.read.error} onRetry={read.again} />
      ) : (
        <>
          {yours && <p className="k-t13 k-m rf-said">This is the file as you changed it. The team does not write over it.</p>}
          <TextBody kind={page ? 'code' : kindOf(picked, read.read.data)} text={bodyOf(picked, read.read.data)} file={picked} />
        </>
      )}
    </Viewer>
  )
}

/** Of the things you asked for that a file is there for, how many there are and which the Reviewer found not met, by their numbers; null when he judged none. */
function notMet(scores: AuditScores, path: string): { all: number; not: number[] } | null {
  const row = resultOf(scores, path)
  if (!row) return null
  const wrong = new Set(scores.steps.flatMap((s) => s.items.filter((i) => judgedAs(i.verdict, i.passed) === 'wrong').map((i) => i.item)))
  return { all: row.items.length, not: row.items.filter((i) => wrong.has(i)) }
}

const bodyOf = (path: string, text: string): string => (path === CHARTER ? charterText(text) || text : text)
const kindOf = (path: string, text: string): 'markdown' | 'text' | 'code' | 'table' | 'json' => (path === CHARTER && charterText(text) ? 'markdown' : (fileKind(path) as 'text'))

/** The head of an open file and what is under it. The words of its buttons stand there as long as its name and the line beside it are whole, and
 *  the line stands beside the name as long as it is whole without them. */
export function Viewer({ name, title, by, tools, children }: { name: string; title?: string; by?: ReactNode; tools?: ReactNode; children: ReactNode }): ReactElement {
  const head = useRef<HTMLElement>(null)
  const fit = useCallback(() => {
    const el = head.current
    if (!el) return
    const cut = (i: number): boolean => el.children[i]!.scrollWidth > el.children[i]!.clientWidth
    el.dataset.fit = 'words'
    if (cut(0) || cut(1)) el.dataset.fit = 'signs'
    if (cut(1)) el.dataset.fit = 'line'
  }, [])
  useLayoutEffect(fit)
  useEffect(() => {
    if (!head.current || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(fit)
    watch.observe(head.current)
    return () => watch.disconnect()
  }, [fit])
  return (
    <section className="rf-view" aria-label={name}>
      <header ref={head}>
        <h2 className="k-ell" title={title}>
          {name}
        </h2>
        <span className="k-t13 k-m rf-by">
          {typeof by === 'string' ? (
            <span className="k-ell" title={by}>
              {by}
            </span>
          ) : (
            by
          )}
        </span>
        {tools}
      </header>
      <div className="rf-body">{children}</div>
    </section>
  )
}

/** "made by W3.2 Refund rules, read by 6 workflows": the one leads to the workflow, the others to its circle with the files open. */
function By({ file: { by, path } }: { file: TreeFile }): ReactElement | null {
  const { nest, go, team } = useRun()
  if (!by || !nest) return null
  const readers = new Set(through(nest, by).readers.filter((r) => r.files.length === 0 || r.files.includes(path)).map((r) => r.node.id)).size
  return (
    <>
      <span className="rf-made">
        made by{' '}
        {team && `${team}, `}
        <button type="button" className="k-lk k-ell" title={`${by.tag} ${by.name}`} onClick={() => go({ side: 'workflow', of: by.id })}>
          <Wf tag={by.tag} name={by.name} />
        </button>
      </span>
      {readers > 0 && (
        <span className="rf-reads">
          , read by{' '}
          <button type="button" className="k-lk" onClick={() => go({ tab: 'map', at: by.id, through: true })}>
            {several(readers, 'workflow')}
          </button>
        </span>
      )}
    </>
  )
}

/** Two states of one file beside each other in the reading: with no `after`, the one that you changed in the project folder. */
function Compared({ before, after, name, against }: { before: string; after: string | null; name: string; against: string }): ReactElement {
  const { deptId, run } = useRun()
  const { read, again } = useRead(async () => {
    const [was, is] = await Promise.all([fetchFileText(deptId, before, run), after === null ? fetchYourFile(deptId, name, run) : fetchFileText(deptId, after, run)])
    return { before: was, after: is }
  }, `${before}|${after ?? ''}`)
  return <Changes read={read} again={again} against={against} />
}
