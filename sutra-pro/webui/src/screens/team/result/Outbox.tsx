import { useEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import type { Outbox as Box } from '../../../api/teamDocs'
import { fetchFileText, fetchRunOutput, fileFrameSrc } from '../../../api/teamResult'
import { TextBody } from '../../../components/ui/FileBody'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { Seg, Select } from '../../../components/ui/controls'
import { KeyValue, Row, Table, Wf } from '../../../components/ui/lists'
import { baseName, fileKind } from '../../../lib/files'
import { clock, day } from '../../../lib/when'
import { useRun } from '../RunContext'
import type { Nest } from '../map/nest'
import { useRead } from '../../../hooks/useRead'
import { several } from '../../../lib/words'
import { Printed } from './ProgramResult'

const COLS = [
  { name: 'To', width: 'minmax(0, 1fr)' },
  { name: 'By', width: 'var(--by, 88px)' },
  { name: 'Messages', width: 'var(--sent, 76px)', right: true },
]

/** Texts that stand beside a program and are never a message. */
const ABOUT_CODE = /^(readme|license|changelog)\b|^requirements.*\.txt$/i

/** The first choice of the question, or words that begin with yes. The engine takes every other answer as a no. */
const YES = /^\s*(?:yes\b|(?:option\s*)?1\s*[.:)]?\s*$)/i

/** The files that the messages are written with: the pages and texts of the workflow that sends, and of the ones it reads. */
export function wordsOf(nest: Nest | null, workflow: string): string[] {
  const flow = nest?.byId.get(workflow)?.flow
  if (!nest || !flow) return []
  const near = [flow, ...flow.reads.map((id) => nest.byId.get(id)?.flow)]
  const paths = near.flatMap((w) => w?.files.map((f) => f.path) ?? []).filter((p) => (['frame', 'markdown'].includes(fileKind(p)) || /\.txt$/i.test(p)) && !ABOUT_CODE.test(baseName(p)))
  return [...new Set(paths)]
}

/** What waits to go out, or went: to whom, by what, how many, and the words it is written with. */
export function Outbox({ box }: { box: Box }): ReactElement {
  const { deptId, run, nest, standing, answered, go, setHeadline } = useRun()
  const files = useMemo(() => wordsOf(nest, box.workflow), [nest, box.workflow])
  const [part, setPart] = useState<'words' | 'said'>('words')
  const [picked, setPicked] = useState('')
  const file = files.includes(picked) ? picked : (files[0] ?? '')
  const from = nest?.byId.get(box.workflow)
  const id = box.real?.id || box.practice
  const shown = file && part === 'words' ? 'words' : 'said'
  // the record has your answer only when the run has taken it
  const answer = box.answer || (answered && (YES.test(answered) ? 'yes' : 'no'))
  const one = box.total === 1, messages = several(box.total, 'message')

  const [h1, sub] = box.real
    ? [box.real.ok && standing.kind === 'ready' ? `${messages} went out.` : '', standing.sub]
    : answer === 'yes'
      ? [`You said yes. ${messages} ${one ? 'goes' : 'go'} out.`, `The program that sends ${one ? 'it' : 'them'} begins now.`]
      : answer === 'no'
        ? ['You said no. Nothing is sent.', 'The team goes on without sending.']
        : [`${messages} ${one ? 'is' : 'are'} ready to go out.`, 'The practice run sent nothing. This is what goes out.']
  useEffect(() => {
    if (h1) setHeadline({ h1, sub })
    return () => setHeadline(null)
  }, [h1, sub, setHeadline])

  return (
    <div className="rr rr-out">
      <div className="rr-to">
        <Table label="Who gets a message" cols={COLS}>
          {box.lines.map((l, i) => (
            <Row key={i} title={l.to} cells={[<Whom to={l.to} />, l.via, l.count]} />
          ))}
        </Table>
      </div>
      <section className="rr-words" aria-label="What they get">
        <KeyValue
          width={72}
          rows={[
            from !== undefined && [
              'Sent by',
              <button key="w" type="button" className="k-lk" onClick={() => go({ side: 'workflow', of: from.id })}>
                <Wf tag={from.tag} name={from.name} />
              </button>,
            ],
            files.length === 1 && ['Written in', baseName(file)],
          ]}
        />
        {(files.length > 1 || (file && id)) && (
          <div className="k-row">
            {file && id && <Seg small label="What to show" value={shown} onChange={setPart} options={[{ value: 'words', label: 'The message' }, { value: 'said', label: box.real ? 'What it printed' : 'The practice run' }]} />}
            <span className="k-gr" />
            {shown === 'words' && files.length > 1 && <Select small label="Which text" value={file} onChange={setPicked} options={files.map((f) => ({ value: f, label: baseName(f) }))} />}
          </div>
        )}
        {shown === 'words' ? <Words key={file} dept={deptId} run={run} file={file} /> : id ? <Said key={id} dept={deptId} run={run} id={id} /> : <Nothing title="The words of the messages are not recorded" text="You find the program that writes them under Files." />}
        <p className="k-t13 k-m rr-foot">
          {box.real
            ? `${box.real.ok ? 'Sent' : 'It ran, but ended with an error,'} ${day(box.real.at)} at ${clock(box.real.at)}.`
            : answer === 'no'
              ? 'You said no. Nothing is sent.'
              : answer === 'yes'
                ? 'You said yes. The program fills in this text for each one.'
                : 'This is the text that the program fills in for each one. Nothing goes out before you say yes.'}
        </p>
      </section>
    </div>
  )
}

/** A long address goes on in a second line, and is parted at its "@" first. */
const Whom = ({ to }: { to: string }): ReactElement => {
  const at = to.indexOf('@') + 1
  return (
    <div className="k-b5 rr-whom">
      {to.slice(0, at)}
      <wbr />
      {to.slice(at)}
    </div>
  )
}

function Words({ dept, run, file }: { dept: string; run: string | undefined; file: string }): ReactElement {
  const kind = fileKind(file)
  const { read, again } = useRead(() => (kind === 'frame' ? Promise.resolve('') : fetchFileText(dept, file, run)), file)
  if (kind === 'frame') return <iframe className="rr-letter" sandbox="" title={baseName(file)} src={fileFrameSrc(dept, file, run)} />
  if (read.status === 'loading') return <Waiting rows={6} label="Opening the message" />
  if (read.status === 'failed') return <Failed title="The message could not be read" error={read.error} onRetry={again} />
  return (
    <div className="k-cd rr-letter">
      <TextBody kind={kind === 'markdown' ? 'markdown' : 'text'} text={read.data} file={file} />
    </div>
  )
}

function Said({ dept, run, id }: { dept: string; run: string | undefined; id: string }): ReactElement {
  const { read, again } = useRead(() => fetchRunOutput(dept, id, run), id)
  if (read.status === 'loading') return <Waiting rows={6} label="Loading what it printed" />
  if (read.status === 'failed' || !read.data) return <Failed title="What it printed could not be read" error={read.status === 'failed' ? read.error : undefined} onRetry={again} />
  return (
    <div className="rr-ran">
      <Printed rec={read.data} />
    </div>
  )
}
