import { useState } from 'react'
import type { ReactElement } from 'react'
import { CLI_PATH_REFUSED, saveCliPath, TEST_REFUSED, testConnector } from '../../../api/connectors'
import { failureWords } from '../../../api/settings'
import { CLAUDE_PAGE } from '../../../api/cliSetup'
import type { SetupProviderInfo } from '../../../api/cliSetup'
import type { TestResult } from '../../../api/connectors'
import { Button, IconButton } from '../../../components/ui/Button'
import { Meter } from '../../../components/ui/controls'
import { Dialog } from '../../../components/ui/Dialog'
import { Mark } from '../../../components/ui/Mark'
import { Menu } from '../../../components/ui/Menu'
import { useCodexSignIn } from '../../../hooks/useCodexSignIn'
import { useWriter } from '../../../hooks/useSettings'
import type { CliSetupState } from '../../../hooks/useCliSetup'
import { money } from '../../../lib/money'
import { exampleProgram } from '../../../lib/paths'
import { clock } from '../../../lib/when'
import { problemOf, Said } from '../../../components/ui/settings'
import { againWords, makerState, percentOf, SHORT } from './modelWords'
import type { Maker } from './modelWords'
import { SetupSteps, SignInLine } from './SetupSteps'

/** Pure: what a finished test says. */
export function testWords(name: string, t: TestResult): string {
  const cost = t.usd === null ? '' : `, for ${money(t.usd)}`
  return `${name} answered in ${t.seconds.toFixed(1)} seconds${cost}.`
}

function ProgramFile({ maker, onDone, onClose }: { maker: Maker; onDone: (text: string) => void; onClose: () => void }): ReactElement {
  const w = useWriter()
  const [path, setPath] = useState(maker.path)
  const save = async (value: string | null): Promise<void> => {
    const ok = await w.run(
      () => saveCliPath(maker.name, value),
      (r) => {
        onDone(value === null ? 'The app looks for the program itself again.' : r.installed ? 'The app uses this file from now on.' : 'Saved, but this file does not answer yet.')
        return ''
      },
      (err) => failureWords(err, 'That file could not be saved. Try again.', CLI_PATH_REFUSED),
    )
    if (ok) onClose()
  }
  const problem = problemOf(w.note)
  return (
    <Dialog
      title={`The program file of ${maker.label}`}
      width={520}
      onClose={onClose}
      foot={
        <>
          <Button look="ghost" disabled={w.busy} onClick={() => void save(null)}>
            Let the app find it
          </Button>
          <Button look="primary" disabled={w.busy || path.trim() === ''} onClick={() => void save(path)}>
            Use this file
          </Button>
        </>
      }
    >
      <p className="dlg-body">Most people never need this. It helps when you keep more than one, or when the app does not find it.</p>
      <input
        className="k-in st-code"
        type="text"
        autoComplete="off"
        spellCheck={false}
        aria-label={`Full path of the program file of ${maker.label}`}
        placeholder={exampleProgram(maker.name)}
        value={path}
        onChange={(e) => setPath(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && path.trim() !== '' && void save(path)}
      />
      {problem && (
        <p className="k-t13 k-bad" role="alert">
          {problem}
        </p>
      )}
    </Dialog>
  )
}

/** The bars of the plan: how much of each window is used, and when it starts again. A window without a figure says so and has no bar. */
function Windows({ maker }: { maker: Maker }): ReactElement | null {
  const windows = maker.detail?.quota?.windows ?? []
  if (!maker.signedIn || windows.length === 0) return null
  return (
    <div className="mk-windows" role="group" aria-label={`What is used of the plan of ${maker.label}`}>
      {windows.map((q) => {
        const pct = percentOf(q.used)
        const n = pct === null ? null : Math.round(pct)
        return (
          <div key={q.key} className="mk-window">
            <span className="k-m k-ell">{q.label}</span>
            {n === null ? <span className="k-m">not known yet</span> : <Meter value={n} total={100} tone={n >= 95 ? 'bad' : n >= 80 ? 'warn' : undefined} label={`${q.label}: ${n} percent used`} />}
            <span className="k-num mk-pct">{n === null ? '' : `${n}%`}</span>
            <span className="k-m">{againWords(q.resetsAt)}</span>
          </div>
        )
      })}
    </div>
  )
}

/** One maker of models: whether it is here and signed in, what is used of its plan, and what can be done with it. */
export function MakerCard({ maker, setup, needed, onChanged }: { maker: Maker; setup: CliSetupState; needed: boolean; onChanged: () => void }): ReactElement {
  const w = useWriter()
  const [choosing, setChoosing] = useState(false)
  const device = useCodexSignIn(onChanged)
  const { mark, text } = makerState(maker)
  const job = maker.setup?.job ?? null
  const running = job?.state === 'running'
  const there = maker.installed && maker.signedIn
  const canInstall = maker.setup?.canInstall === true
  const asking = device.phase === 'pending' && device.start !== null
  // a second model that nobody asked for is no fault: say that it can wait
  const sub = !maker.installed && !running && !needed ? `${text} You do not need it: it can step in when ${SHORT[maker.name === 'claude' ? 'codex' : 'claude']} cannot.` : text
  const lookAgain = async (): Promise<SetupProviderInfo | null> => {
    onChanged()
    return (await setup.recheck())?.providers.find((p) => p.name === maker.name) ?? null
  }
  const again = async (): Promise<void> => {
    const now = await lookAgain()
    if (!now) return w.say('error', 'It could not look now. Check that Sutra Pro is still running, then try again.')
    const same = now.installed === maker.installed && now.signedIn === maker.signedIn && (!now.installed || now.path === (maker.setup?.path ?? ''))
    w.say('ok', `Looked at ${clock(Date.now() / 1000)}${same ? ', nothing new.' : now.installed ? `, and found ${maker.label}.` : `. ${maker.label} is not here any more.`}`)
  }
  const test = (): void => {
    void w.run(
      () => testConnector(maker.name),
      (t) => testWords(SHORT[maker.name], t),
      (err) => failureWords(err, `${SHORT[maker.name]} did not answer. Try again in a moment.`, TEST_REFUSED),
    )
  }
  const main = (): ReactElement | null => {
    if (running)
      return (
        <Button look="ghost" onClick={() => setup.stop(job.id)}>
          Stop
        </Button>
      )
    if (there)
      return (
        <Button icon="play" disabled={w.busy} onClick={test}>
          {w.busy ? 'Testing…' : 'Test it'}
        </Button>
      )
    if (canInstall)
      return (
        <Button icon={maker.installed ? 'key' : 'download'} look={needed ? 'primary' : 'outline'} disabled={setup.busy || setup.running} onClick={() => setup.begin(maker.name)}>
          {maker.installed ? 'Sign in' : 'Set it up'}
        </Button>
      )
    if (maker.name === 'codex' && maker.installed && !asking)
      return (
        <Button icon="key" disabled={device.busy} onClick={device.begin}>
          Sign in
        </Button>
      )
    return null
  }
  return (
    <section className="k-cd mk-card" aria-label={maker.label}>
      <div className="mk-head">
        <Mark state={mark} size={18} />
        <div className="k-gr">
          <h2 className="k-t16">{maker.label}</h2>
          <p className="k-t13 k-m">{sub}</p>
        </div>
        {asking && (
          <Button look="ghost" onClick={device.cancel}>
            Stop
          </Button>
        )}
        {main()}
        {!running && (
          <Menu
            label={`More about ${maker.label}`}
            width={300}
            items={[
              maker.installed && maker.detail?.version ? { label: `Version ${maker.detail.version}`, sub: maker.path || 'the program file is not known', icon: 'info', still: true } : null,
              { label: 'Look for it again', icon: 'refresh', onPick: () => void again() },
              { label: 'Choose another program file', icon: 'file', onPick: () => setChoosing(true) },
            ]}
            trigger={(p) => <IconButton {...p} icon="more" label={`More about ${maker.label}`} title="Version, program file" />}
          />
        )}
      </div>
      <Windows maker={maker} />
      {job && (running || !there) && <SetupSteps job={job} />}
      {asking && device.start && (
        <ol className="mk-steps">
          <SignInLine url={device.start.url} code={device.start.code} />
        </ol>
      )}
      {!there && !canInstall && maker.setup?.blocker && !maker.installed && <p className="k-t13 k-m">{maker.setup.blocker}{maker.name === 'claude' && ' '}{maker.name === 'claude' && <a className="k-lk blue" href={CLAUDE_PAGE} target="_blank" rel="noreferrer noopener">Get it from claude.com</a>}</p>}
      {(problemOf(w.note) || (device.note && !asking)) && (
        <p className="k-t13 k-bad" role="alert">
          {problemOf(w.note) ?? device.note}
        </p>
      )}
      <Said note={w.note} />
      {choosing && (
        <ProgramFile
          maker={maker}
          onClose={() => setChoosing(false)}
          onDone={(said) => {
            w.say('ok', said)
            void lookAgain()
          }}
        />
      )}
    </section>
  )
}
