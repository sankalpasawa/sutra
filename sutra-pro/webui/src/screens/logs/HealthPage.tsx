import '../../styles/logs.css'
import { Fragment, useEffect } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { sortChecks, splitTicks } from '../../api/logs'
import { fileSize } from '../../lib/words'
import type { DoctorCheck, OpsInfo } from '../../api/logs'
import { fetchSafeCopy } from '../../api/safeCopy'
import { Button, LinkButton } from '../../components/ui/Button'
import { Disclosure } from '../../components/ui/Disclosure'
import { Icon } from '../../components/ui/Icon'
import { KeyValue } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { Failed, Waiting } from '../../components/ui/States'
import { useDiagnostics, useHealth } from '../../hooks/useLogs'
import { useLiveData } from '../../hooks/useSettings'
import { howLong, when } from '../../lib/when'
import { CopyIt } from '../settings/CopyIt'
import { Part } from '../../components/ui/settings'
import { SettingsFrame } from '../../components/ui/SettingsFrame'
import { tellIndex } from '../../hooks/useIndexCounts'
import { checkAbout, checkFound, checkLink, checkMark, checkName, checkPlace, checkTodo, healthHead, needsLook } from './healthWords'

/** Words with a command in them. */
const Ticked = ({ text }: { text: string }): ReactElement => (
  <>
    {splitTicks(text).map((p, i) =>
      p.code ? (
        <code key={i} className="st-code">
          {p.text}
        </code>
      ) : (
        <Fragment key={i}>{p.text}</Fragment>
      ),
    )}
  </>
)

/** The command that brings the newest safe copy back, as this computer runs it. */
function LastCopy(): ReactElement | null {
  const { state } = useLiveData(fetchSafeCopy)
  if (state.status === 'loading') return null
  if (state.status === 'error') return <p className="k-t13 k-m">The safe copies could not be read. They are in the folder backups of the data folder.</p>
  if (!state.data) return <p className="k-t13 k-m">There is no safe copy yet.</p>
  return (
    <p className="k-t13 k-m hl-log">
      The last one is from {when(state.data.at)}. With the app closed, run this in a terminal: <code className="st-code">{state.data.restore}</code>
      <CopyIt text={state.data.restore}>Copy the command</CopyIt>
    </p>
  )
}

/** One thing that needs a look: what it is, why it matters, how to put it right, then what the app found, word for word. */
function Problem({ check, info }: { check: DoctorCheck; info: OpsInfo | null }): ReactElement {
  const link = checkLink(check)
  const place = checkPlace(check, info)
  return (
    <section className={`k-cd hl-problem ${check.status === 'fail' ? 'bad' : 'ask'}`} aria-label={checkName(check)}>
      <Mark state={checkMark(check)} size={18} />
      <div className="k-gr">
        <h2 className="k-t16">
          {checkName(check)} {check.status === 'fail' ? 'does not work' : 'needs a look'}
        </h2>
        <p className="k-t14">{checkAbout(check)}</p>
        {checkTodo(check) && (
          <p className="k-t14">
            <b>How to put it right:</b> <Ticked text={checkTodo(check)} />
          </p>
        )}
        {place && (
          <p className="k-t13 k-m hl-log">
            {place.words} <code className="st-code">{place.path}</code>
            <CopyIt text={place.path}>Copy the path</CopyIt>
          </p>
        )}
        {check.id === 'database' && <LastCopy />}
        {(check.detail || check.fix) && (
          <Disclosure className="hl-raw" title="What the check says, word for word">
            <p className="k-t13 k-m k-wrap">
              {check.detail && `${check.detail}. `}
              <Ticked text={check.fix} />
            </p>
          </Disclosure>
        )}
      </div>
      {link &&
        (link.to.startsWith('https:') ? (
          <a className="btn" href={link.to} target="_blank" rel="noreferrer">
            {link.label}
          </a>
        ) : (
          <LinkButton to={link.to}>{link.label}</LinkButton>
        ))}
    </section>
  )
}

const Has = ({ yes, children }: { yes?: boolean; children: string }): ReactElement => (
  <li className="hl-has">
    <span className={yes ? 'k-m' : 'k-bad'}>
      <Icon name={yes ? 'check' : 'x'} size={15} />
    </span>
    <span>{children}</span>
  </li>
)

function SupportFile({ logPath }: { logPath: string | null }): ReactElement {
  const { state, download } = useDiagnostics()
  return (
    <Part title="A file for someone who helps you">
      <div className="k-cd hl-file">
        <div>
          <h3 className="k-t13">In it</h3>
          <ul>
            <Has yes>this page, and the versions</Has>
            <Has yes>the last messages of the app, without keys</Has>
            <Has yes>your settings, the names and sizes of folders</Has>
          </ul>
        </div>
        <div>
          <h3 className="k-t13">Never in it</h3>
          <ul>
            <Has>chats, prompts and files</Has>
            <Has>keys, passwords, the file with the keys</Has>
          </ul>
        </div>
        <Button icon="download" disabled={state.status === 'preparing'} onClick={download}>
          {state.status === 'preparing' ? 'One moment' : 'Make the file'}
        </Button>
      </div>
      <p className={`k-t13 ${state.status === 'error' ? 'k-bad' : 'k-m'}`} role="status">
        {state.status === 'saved' ? `${state.fileName} is in your downloads. It stays there until you send it to someone.` : state.status === 'error' ? 'The file could not be made. Check that Sutra Pro is still running, then try again.' : 'It is made on this computer and goes nowhere by itself.'}
      </p>
      {logPath && (
        <p className="k-t13 k-m hl-log">
          The app writes its own log to <code className="st-code">{logPath}</code>
          <CopyIt text={logPath}>Copy the path</CopyIt>
        </p>
      )}
    </Part>
  )
}

const count = (n: number): string => n.toLocaleString('en-US')
function Numbers({ info }: { info: OpsInfo }): ReactElement {
  const es = info.engineSettings
  return (
    <Disclosure className="hl-numbers" title="The numbers of the app">
      <KeyValue
        width={176}
        rows={[
          info.version !== null && ['Version', info.version],
          info.uptimeS !== null && ['Running for', howLong(info.uptimeS)],
          info.liveTasks !== null && ['Teams at work', count(info.liveTasks)],
          info.port !== null && ['Address', `127.0.0.1:${info.port}`],
          info.offline !== null && ['Network', info.offline ? 'off, no model is asked' : 'on'],
          info.schema !== null && ['Database', `version ${info.schema}${info.schemaExpected !== null && info.schemaExpected !== info.schema ? `, this app needs ${info.schemaExpected}` : ''}${info.dbBytes !== null ? `, ${fileSize(info.dbBytes)}` : ''}`],
          info.freeBytes !== null && ['Room on the disk', `${fileSize(info.freeBytes)} free`],
          info.atomLog !== null && ['Steps in the work log', count(info.atomLog.rows)],
          info.usageRows !== null && ['Calls on record', count(info.usageRows)],
          es !== null && [
            'Engine settings',
            <Fragment key="engine">
              {es.problem ? 'what you changed cannot be read' : es.fields.length > 0 ? `${es.fields.length} changed by you` : 'as they came'}
              {es.env.length > 0 && `, ${es.env.length} set outside the app`}.{' '}
              <Link className="k-lk blue" to="/settings?group=engine">
                Open Engine
              </Link>
            </Fragment>,
          ],
          info.python !== null && ['Python', info.python],
          info.platform !== null && ['System', info.platform],
        ]}
      />
    </Disclosure>
  )
}

/** Logs, Health: what the app checked on this computer. What needs a look stands first, with the way to put it right. */
export function HealthPage(): ReactElement {
  const { doctor, doctorError, info, checking, recheck } = useHealth()
  useEffect(() => {
    if (doctor) tellIndex({ health: doctor.checks.some((c) => c.status === 'fail') ? 'bad' : doctor.checks.some((c) => c.status === 'warn') ? 'ask' : 'done' })
  }, [doctor])
  const head = doctor ? healthHead(doctor) : { h1: doctorError !== null ? 'The checks could not be read.' : 'One moment.', sub: undefined }
  const checks = doctor ? sortChecks(doctor.checks) : []
  return (
    <SettingsFrame
      on="Health"
      size="wide"
      {...head}
      actions={
        <Button icon="refresh" disabled={checking} onClick={recheck}>
          {checking ? 'Checking' : 'Check again'}
        </Button>
      }
    >
      {!doctor && (doctorError !== null ? <Failed left title="The checks could not be read." error={doctorError} onRetry={recheck} /> : <Waiting label="Checking" />)}
      {doctor && doctorError !== null && (
        <p className="k-t14 k-bad" role="alert">
          The new check did not go through. What you see is from before.
        </p>
      )}
      {checks.filter(needsLook).map((c) => (
        <Problem key={c.id} check={c} info={info} />
      ))}
      {checks.some((c) => !needsLook(c)) && (
        <ul className="hl-fine" aria-label="The other checks">
          {checks
            .filter((c) => !needsLook(c))
            .map((c) => (
              <li key={c.id} title={c.detail || checkAbout(c)}>
                <Mark state={checkMark(c)} size={15} label={c.status === 'ok' ? 'works' : 'not checked'} />
                <span className="k-b5">{checkName(c)}</span>
                <span className="k-m">{checkFound(c)}</span>
              </li>
            ))}
        </ul>
      )}
      <SupportFile logPath={info?.logPath ?? null} />
      {info && <Numbers info={info} />}
    </SettingsFrame>
  )
}
