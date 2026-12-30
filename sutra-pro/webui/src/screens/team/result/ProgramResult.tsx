import { useState } from 'react'
import type { ReactElement } from 'react'
import { ApiError } from '../../../api/client'
import { fetchRunOutput, openRunOutput, resultDownloadHref, showRunOutputFolder } from '../../../api/teamResult'
import type { RealRun, RunRecord, RunStatus } from '../../../api/teamResult'
import { Button, IconButton } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import { Status } from '../../../components/ui/Mark'
import type { State } from '../../../components/ui/Mark'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { Seg, Select } from '../../../components/ui/controls'
import { KeyValue } from '../../../components/ui/lists'
import { useSaid } from '../../../components/ui/useSaid'
import { baseName } from '../../../lib/files'
import { howLong, when } from '../../../lib/when'
import { useRun } from '../RunContext'
import { useRead } from '../../../hooks/useRead'
import { several } from '../../../lib/words'
import { Beside } from './Asked'
import { Copied } from './Copied'
import { changeLine } from './record'

type Part = 'made' | 'said' | 'how'

const HOW: Record<Exclude<RunStatus, ''>, { state: State; words: string }> = {
  passed: { state: 'done', words: 'It did what you asked for.' },
  partial: { state: 'ask', words: 'It did a part of what you asked for.' },
  failed: { state: 'bad', words: 'It did not work.' },
  not_judged: { state: 'off', words: 'Nobody has judged what it did.' },
}

/** The result is a program: how it is run, its last run for real, what that made and printed, and how it was judged. */
export function ProgramResult({ runs, onChecked }: { runs: readonly RealRun[]; onChecked: () => void }): ReactElement {
  const { deptId, run } = useRun()
  const latest = runs[runs.length - 1]!
  const [picked, setPicked] = useState('')
  const row = runs.find((r) => r.id === picked) ?? latest
  const { read, again } = useRead(
    () =>
      fetchRunOutput(deptId, row.id, run).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return null // the run left no record that can be read
        throw e
      }),
    run ?? '',
    row.id,
  )
  const rec = read.status === 'ready' && read.data?.receipt === row.id ? read.data : null
  return (
    <div className="rr rr-page">
      <section className="rr-box" aria-label="The run of the program">
        {rec ? (
          <Ran key={row.id} rec={rec} />
        ) : read.status === 'failed' ? (
          <Failed title="The run could not be read" error={read.error} onRetry={again} />
        ) : read.status === 'ready' && read.data === null ? (
          <Nothing title="This run left no record that can be read here" text="What it made is in the folder." />
        ) : (
          <Waiting rows={8} label="Loading the run" />
        )}
      </section>
      <Beside onChecked={onChecked} acts={<Acts rec={rec} />}>
        {runs.length > 1 && (
          <div className="rr-runs">
            <span className="k-t13 k-m">{several(runs.length, 'run')} for real</span>
            <Select small label="Which run" value={row.id} onChange={setPicked} options={[...runs].reverse().map((r) => ({ value: r.id, label: `${when(r.t) || r.id}${r === latest ? ', the last one' : ''}${r.exit === 0 ? '' : ', with an error'}` }))} />
          </div>
        )}
      </Beside>
    </div>
  )
}

function Acts({ rec }: { rec: RunRecord | null }): ReactElement {
  const { deptId, run, archived, ask } = useRun()
  const { said, say } = useSaid()
  const press = async (act: typeof openRunOutput): Promise<void> => {
    if (!rec) return
    const answer = await act(deptId, rec.receipt, run)
    if (!answer.ok) say(answer.error)
  }
  return (
    <>
      {said}
      {rec?.main && (
        <Button look="primary" icon="open" className="k-ell" onClick={() => void press(openRunOutput)}>
          Open {baseName(rec.main.path)}
        </Button>
      )}
      {!run && !archived && (
        <Button icon="play" disabled={!rec} title="Puts it to the Chief of Staff in the chat" onClick={() => rec && ask(`Run it again, for real: ${rec.command.join(' ')}`)}>
          Run it again
        </Button>
      )}
      {rec?.main?.copied && (
        <a className="btn" href={resultDownloadHref(deptId, rec.receipt, run)} download={baseName(rec.main.path)}>
          <Icon name="download" size={14} />
          Download
        </a>
      )}
      <Button icon="folder" disabled={!rec} onClick={() => void press(showRunOutputFolder)}>
        Open the folder
      </Button>
    </>
  )
}

/** One run of the program: its line, and one of three things about it at a time. */
function Ran({ rec }: { rec: RunRecord }): ReactElement {
  const failed = rec.status === 'failed'
  const [part, setPart] = useState<Part>(rec.main && !failed ? 'made' : 'said')
  const { said, say } = useSaid()
  const printed = [rec.stdout.tail, rec.stderr.tail].filter(Boolean).join('\n')
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(part === 'how' ? rec.command.join(' ') : printed)
      say('Copied.')
    } catch {
      say('It could not be copied.')
    }
  }
  const verdict = rec.status && HOW[rec.status]
  return (
    <>
      {said}
      <header>
        <Icon name="code" size={14} />
        <span className="k-gr k-ell" title={rec.command.join(' ')}>
          <b>{baseName(programOf(rec.command))}</b>
          {rec.endedAt && `, run ${when(rec.endedAt)}, ${rec.dryRun ? 'only to practise: nothing was sent' : 'for real'}`}
        </span>
        <Seg
          small
          label="What to show"
          value={part}
          onChange={setPart}
          options={[...(rec.main || rec.results.length ? [{ value: 'made' as const, label: 'What it made' }] : []), { value: 'said' as const, label: 'What it said' }, { value: 'how' as const, label: 'How it ran' }]}
        />
        <IconButton icon="copy" label={part === 'how' ? 'Copy the command' : 'Copy what it printed'} onClick={() => void copy()} />
      </header>
      <div className="rr-ran">
        <div className="rr-verdict">
          {verdict && <Status state={verdict.state}>{failed ? endOf(rec) : verdict.words}</Status>}
          {rec.summary && (
            <p title={rec.summary.by === 'audit' ? 'Written by the Reviewer, who read the result' : "Written by code, from the run's record"}>{rec.summary.text}</p>
          )}
        </div>
        {part === 'made' ? (
          rec.main ? (
            <Copied rec={rec} />
          ) : (
            <Paths files={rec.results} />
          )
        ) : part === 'said' ? (
          <Printed rec={rec} />
        ) : (
          <>
            <KeyValue
              rows={[
                ['Command', <code key="c">{rec.command.join(' ')}</code>],
                ['Folder', rec.folderShown],
                ['How it ended', endOf(rec)],
                lastedOf(rec) !== null && ['It took', lastedOf(rec)! < 1 ? 'less than a second' : howLong(lastedOf(rec)!)],
                ['In the folder', changeLine(rec)],
              ]}
            />
            <Paths files={[...rec.created, ...rec.changed]} />
          </>
        )}
      </div>
    </>
  )
}

/** The program among the words of a command: the first one that is a file, else the first. */
const programOf = (command: readonly string[]): string => command.slice(1).find((w) => /\.[a-z]{1,4}$/i.test(w)) ?? command[0] ?? 'The program'

const endOf = (r: RunRecord): string => (r.timedOut ? 'It was stopped: it took too long.' : r.exit === 0 ? 'It ended by itself, without an error.' : `It ended with an error${r.exit === null ? '' : ` (${r.exit})`}.`)

function lastedOf(r: RunRecord): number | null {
  const s = (Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 1000
  return Number.isFinite(s) && s >= 0 ? s : null
}

export function Printed({ rec }: { rec: RunRecord }): ReactElement {
  const cut = (t: RunRecord['stdout']): ReactElement | null => (t.truncated ? <p className="k-t13 k-m">{`The last lines of ${several(t.linesTotal, 'line')}.`}</p> : null)
  if (!rec.stdout.tail && !rec.stderr.tail) return <p className="k-m">It printed nothing.</p>
  return (
    <>
      {rec.stdout.tail && <pre className="k-cb fb-text">{rec.stdout.tail}</pre>}
      {cut(rec.stdout)}
      {rec.stderr.tail && (
        <>
          <h3 className="k-t14 k-b5">Errors and warnings</h3>
          <pre className="k-cb fb-text">{rec.stderr.tail}</pre>
          {cut(rec.stderr)}
        </>
      )}
      {rec.status !== 'failed' && <p className="k-t13 k-m">{endOf(rec)}</p>}
    </>
  )
}

const Paths = ({ files }: { files: readonly string[] }): ReactElement | null =>
  files.length === 0 ? null : (
    <ul className="rr-paths">
      {files.map((f) => (
        <li key={f}>
          <Icon name="file" size={14} />
          <span className="k-ell" title={f}>
            {f}
          </span>
        </li>
      ))}
    </ul>
  )
