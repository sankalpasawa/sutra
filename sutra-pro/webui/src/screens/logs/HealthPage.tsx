import '../../styles/logs.css'
import { Fragment, useEffect } from 'react'
import type { ReactElement } from 'react'
import { bytesText, sortChecks, splitTicks } from '../../api/logs'
import type { DoctorCheck, OpsInfo } from '../../api/logs'
import { Button, LinkButton } from '../../components/ui/Button'
import { Disclosure } from '../../components/ui/Disclosure'
import { Icon } from '../../components/ui/Icon'
import { KeyValue } from '../../components/ui/lists'
import { Mark } from '../../components/ui/Mark'
import { Failed, Waiting } from '../../components/ui/States'
import { useDiagnostics, useHealth } from '../../hooks/useLogs'
import { howLong } from '../../lib/when'
import { CopyIt } from '../settings/CopyIt'
import { Part } from '../settings/pieces'
import { SettingsFrame } from '../settings/SettingsFrame'
import { tellIndex } from '../settings/useIndexCounts'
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
          info.schema !== null && ['Database', `version ${info.schema}${info.schemaExpected !== null && info.schemaExpected !== info.schema ? `, this app needs ${info.schemaExpected}` : ''}${info.dbBytes !== null ? `, ${bytesText(info.dbBytes)}` : ''}`],
          info.freeBytes !== null && ['Room on the disk', `${bytesText(info.freeBytes)} free`],
          info.atomLog !== null && ['Steps in the work log', count(info.atomLog.rows)],
          info.usageRows !== null && ['Calls on record', count(info.usageRows)],
          es !== null && ['Engine settings', [es.source ?? 'not known', es.fields.length > 0 ? `set: ${es.fields.join(', ')}` : '', es.env.length > 0 ? `variables: ${es.env.join(', ')}` : '', es.problem ? `the file cannot be read: ${es.problem}` : ''].filter(Boolean).join('; ')],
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
  const head = doctor ? healthHead(doctor) : { h1: doctorError ? 'The checks could not be read.' : 'One moment.', sub: undefined }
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
      {!doctor && (doctorError ? <Failed left title="The checks could not be read." text="Check that Sutra Pro is still running, then try again." onRetry={recheck} /> : <Waiting label="Checking" />)}
      {doctor && doctorError && (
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
