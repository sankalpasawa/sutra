import { useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { artifactUrl, fetchArtifactText, fetchProgram, openArtifactFile, showArtifactInFolder } from '../../api/catalog'
import type { Result, ResultPart } from '../../api/results'
import { Button, IconButton, LinkButton } from '../../components/ui/Button'
import { CopyButton } from '../../components/ui/CopyButton'
import { Disclosure } from '../../components/ui/Disclosure'
import { FileImage, TextBody } from '../../components/ui/FileBody'
import { Icon } from '../../components/ui/Icon'
import { Mark } from '../../components/ui/Mark'
import { Menu } from '../../components/ui/Menu'
import { SidePanel } from '../../components/ui/Page'
import { Nothing, Waiting } from '../../components/ui/States'
import { KeyValue } from '../../components/ui/lists'
import { useSaid } from '../../components/ui/useSaid'
import { baseName, fileKind } from '../../lib/files'
import { teamRoute } from '../../lib/routes'
import { saveFile } from '../../lib/saveFile'
import { day, when } from '../../lib/when'
import { useRead } from '../team/side/useRead'
import { ShareDialog } from './ShareDialog'
import { Part } from './pieces'
import { fileRole } from './words'
import { several } from '../../lib/words'

/** Files of a part that are named here; the rest stand on the Files view of the run. */
const FEW = 12

/** One result, beside the list: which project made it, what was checked, its files, how to use it, and what another agent reads. */
export function ResultPanel({ result, onClose }: { result: Result | null; onClose: () => void }): ReactElement {
  if (!result)
    return (
      <SidePanel label="Result" title="Result" sign={<Icon name="box" size={16} />} onClose={onClose}>
        <Nothing left title="This result is not here" text="Its project may be archived, or its run was removed." />
      </SidePanel>
    )
  return (
    <SidePanel label="Result" title={result.title} sign={<Icon name="box" size={16} />} onClose={onClose}>
      <Body r={result} />
    </SidePanel>
  )
}

function Body({ r }: { r: Result }): ReactElement {
  const [sharing, setSharing] = useState(false)
  const files = r.parts.flatMap((p) => p.files)
  const picture = files.find((f) => fileKind(f.path) === 'image')
  const data = files.find((f) => fileKind(f.path) === 'json')
  const program = r.parts.find((p) => p.isProgram)
  const at = when(r.endedAt)
  return (
    <>
      <div className="k-col lb-lead">
        <p className="k-t14 k-f2 k-wrap">
          {r.parts.map((p) => p.label).join(', ')}, {several(r.fileCount, 'file')}.{' '}
          <Link className="k-lk lb-under" to={teamRoute(r.team)}>
            {r.teamName}
          </Link>{' '}
          {r.finished ? 'finished it' : 'was stopped'} {day(r.endedAt) === 'today' ? `today at ${at}` : at}.{!r.finished && ' This is what it left.'}
        </p>
        <div className="k-row lb-acts">
          <LinkButton look="primary" to={teamRoute(r.team, { run: r.run, tab: 'result' })}>
            Open it
          </LinkButton>
          {program && (
            <Button icon="share" title="Share it with everyone who uses Sutra" onClick={() => setSharing(true)}>
              Pass on
            </Button>
          )}
        </div>
      </div>
      {picture && <FileImage src={artifactUrl(r.team, picture.path, r.run)} file={picture.path} />}
      {program ? <Program r={r} part={program} /> : <Checked r={r} tests={null} />}
      {r.parts.map((p) => (
        <Files key={p.type} r={r} part={p} title={r.parts.length > 1 ? p.label : 'Files'} />
      ))}
      {data && (
        <Disclosure title="What another agent reads" className="lb-data">
          <Data r={r} path={data.path} />
        </Disclosure>
      )}
      {program && sharing && <ShareDialog name={r.title} item={{ kind: 'program', run: r.run, type: program.type }} dept={r.team} onClose={() => setSharing(false)} />}
    </>
  )
}

/** Of the things you asked for, how many are there, and how many nobody looked at. */
const askedWords = ({ asked, unchecked }: Result): string =>
  asked ? `${asked.passed} of ${asked.of} ${asked.passed === 1 ? 'is' : 'are'} there${unchecked > 0 ? `, ${unchecked} not checked` : ''}` : 'not checked'

const Checked = ({ r, tests }: { r: Result; tests: { passed: number; of: number } | null }): ReactElement | null =>
  r.workflows || tests || r.asked || r.unchecked > 0 ? (
    <Part title="Checked">
      <KeyValue
        width={104}
        rows={[
          r.workflows && ['Workflows', `${r.workflows.passed} of ${r.workflows.of} built`],
          tests && ['Tests', `${tests.passed} of ${tests.of} passed`],
          (r.asked || r.unchecked > 0) && ['You asked for', askedWords(r)],
        ]}
      />
    </Part>
  ) : null

/** What the run recorded about a program it made: its tests, how it is started, and when it last did real work. */
function Program({ r, part }: { r: Result; part: ResultPart }): ReactElement {
  const { read } = useRead(() => fetchProgram(r.team, r.run, part.type), `${r.run}|${part.type}`)
  const facts = read.status === 'ready' ? read.data : null
  const tests = facts?.tests ?? []
  return (
    <>
      <Checked r={r} tests={tests.length > 0 ? { passed: tests.filter((t) => t.pass).length, of: tests.length } : null} />
      {facts?.command && (
        <Part title="How to start it">
          <code className="k-cb lb-command">{facts.command}</code>
          <div>
            <CopyButton className="btn sm" label="command" value={facts.command} text="Copy the command" />
          </div>
          <p className="k-t13 k-m">
            {facts.realRun ? (
              <>
                Its last real run {facts.realRun.time ? `(${when(facts.realRun.time)}) ` : ''}
                {facts.realRun.status === 'passed' || facts.realRun.status === 'ok' ? 'went well' : `ended as “${facts.realRun.status}”`}.
              </>
            ) : (
              'This program has not been run for real yet.'
            )}
          </p>
        </Part>
      )}
      {tests.length > 0 && (
        <Part title="Its tests" end={tests.length}>
          <ul className="lb-list k-t14">
            {tests.map((t) => (
              <li key={t.file} title={t.evidence || undefined}>
                <Mark state={t.pass ? 'done' : 'bad'} size={15} label={t.pass ? 'passed' : 'failed'} />
                <span className="k-gr k-ell">{baseName(t.file)}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}
    </>
  )
}

function Files({ r, part, title }: { r: Result; part: ResultPart; title: string }): ReactElement {
  const { said, say } = useSaid()
  const ask = async (act: typeof openArtifactFile, path: string): Promise<void> => {
    const got = await act(r.team, path, r.run)
    if (!got.ok) say(got.error)
  }
  return (
    <Part title={title} end={part.fileCount}>
      <ul className="lb-results">
        {part.files.slice(0, FEW).map((f) => (
          <li key={f.path} className="k-row k-t14">
            <span className="k-m lb-sign">
              <Icon name={fileKind(f.path) === 'image' ? 'image' : 'file'} size={14} />
            </span>
            <Link className="k-lk k-gr k-ell" to={teamRoute(r.team, { file: f.path, run: r.run, tab: 'files' })} title={f.path}>
              {baseName(f.path)}
            </Link>
            <span className="k-t12 k-m">{fileRole(f.path)}</span>
            <Menu
              label={`More for ${baseName(f.path)}`}
              width={220}
              trigger={(p) => <IconButton small icon="more" label={`More for ${baseName(f.path)}`} {...p} />}
              items={[
                { label: 'Download', icon: 'download', onPick: () => saveFile(artifactUrl(r.team, f.path, r.run), baseName(f.path)) },
                { label: 'Open in its own app', icon: 'open', onPick: () => void ask(openArtifactFile, f.path) },
                { label: 'Show it in its folder', icon: 'folder', onPick: () => void ask(showArtifactInFolder, f.path) },
              ]}
            />
          </li>
        ))}
      </ul>
      {part.fileCount > FEW && (
        <Link className="k-lk blue k-t13" to={teamRoute(r.team, { run: r.run, tab: 'files' })}>
          All {part.fileCount.toLocaleString()} files
        </Link>
      )}
      {said}
    </Part>
  )
}

function Data({ r, path }: { r: Result; path: string }): ReactElement {
  const { read } = useRead(() => fetchArtifactText(r.team, path, r.run), `${r.run}|${path}`)
  if (read.status === 'loading') return <Waiting rows={2} label="Loading the data" />
  if (read.status === 'failed') return <p className="k-t13 k-m">It cannot be shown here. It may be over 2 MB.</p>
  return (
    <div className="lb-json">
      <TextBody kind="json" text={read.data} file={path} />
    </div>
  )
}
