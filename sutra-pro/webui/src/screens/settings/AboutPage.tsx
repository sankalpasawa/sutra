import { useState } from 'react'
import type { ReactElement } from 'react'
import { bytesText, fetchOpsInfo } from '../../api/logs'
import type { OpsInfo } from '../../api/logs'
import { failureWords } from '../../api/settings'
import { checkForUpdate, saveUpdateSetting, UPDATE_REFUSED } from '../../api/updates'
import type { UpdateCheck, UpdateSetting } from '../../api/updates'
import { Button } from '../../components/ui/Button'
import { Switch } from '../../components/ui/controls'
import { Icon } from '../../components/ui/Icon'
import { KeyValue } from '../../components/ui/lists'
import { useLiveData, useUpdateSetting, useWriter } from '../../hooks/useSettings'
import type { Loaded } from '../../hooks/useSettings'
import { day, when } from '../../lib/when'
import { CopyIt } from './CopyIt'
import { Part, problemOf, Ready, Said, Setting } from './pieces'
import { SettingsFrame } from './SettingsFrame'

const BACKUP = 'sutra-pro backup'
/** The states of the last look that say a newer version is there (sutra_app/ops/update_state.py). */
const NEWER = ['available', 'downloading', 'ready', 'tell_only', 'installing']

const loaded = <T,>(s: Loaded<T>): T | null => (s.status === 'ready' ? s.data : null)

/** Pure: when it last looked for a newer version, in words. */
export function lookedWords(s: UpdateSetting | null, now: Date = new Date()): string {
  const at = s?.last?.at ?? null
  if (at === null) return 'It has not looked for a newer one yet.'
  const on = day(at, now)
  return `Looked for a newer one ${on === 'today' ? `today at ${when(at, now)}` : when(at, now)}.`
}

function headline(info: OpsInfo | null, s: UpdateSetting | null, found: UpdateCheck | null): { h1: string; sub: string } {
  const version = info?.version ?? ''
  const newer = found ? (found.newer ? found.latest : '') : s?.last && NEWER.includes(s.last.state) ? s.last.version : ''
  const current = found ? !found.newer && !found.error : s?.last?.state === 'up_to_date'
  const h1 = newer && newer !== version ? `Sutra Pro ${newer} is out.` : current ? 'Sutra Pro is up to date.' : version ? `This is Sutra Pro ${version}.` : 'About Sutra Pro.'
  return { h1, sub: [version ? `Version ${version}.` : '', s?.offline ? 'The app runs offline, so it does not look for a newer one.' : lookedWords(s)].filter(Boolean).join(' ') }
}

const facts = (i: OpsInfo): Array<readonly [string, string]> => [
  ['Version', i.version ?? 'not known'],
  ['Data folder', i.dataDir ?? 'not known'],
  ['Database', `${i.schema === null ? 'not known' : `version ${i.schema}`}${i.schema !== null && i.schemaExpected !== null && i.schema !== i.schemaExpected ? `, and the app expects ${i.schemaExpected}` : ', in order'}, ${bytesText(i.dbBytes)}`],
  ['Free on the disk', bytesText(i.freeBytes)],
  ['Connector', i.connector ?? 'not known'],
  ['Engine', i.engine ?? 'not known'],
  ['Network', i.offline ? 'offline: nothing leaves this computer' : 'only this computer can open the app'],
  ['System', [i.platform, i.python && `Python ${i.python}`].filter(Boolean).join(', ') || 'not known'],
]

const Out = ({ to, children }: { to: string; children: string }): ReactElement => (
  <a className="btn" href={to} target="_blank" rel="noreferrer noopener">
    <Icon name="open" size={14} />
    {children}
  </a>
)

/** Settings, About: the version and how to get a newer one, a safe copy, and the facts of this computer. */
export function AboutPage(): ReactElement {
  const info = useLiveData(fetchOpsInfo)
  const setting = useUpdateSetting()
  const w = useWriter()
  const [found, setFound] = useState<UpdateCheck | null>(null)
  const i = loaded(info.state)
  const s = loaded(setting.state)

  const look = (): void => {
    void w.run(
      checkForUpdate,
      (c) => {
        setFound(c)
        void setting.reload()
        return ''
      },
      (err) => failureWords(err, 'It could not look for a new version. Try again.', UPDATE_REFUSED),
      'look',
    )
  }
  const auto = (on: boolean): void => {
    void w.run(
      () => saveUpdateSetting(on),
      (next) => {
        setting.replace(next)
        return on ? 'Saved. The app looks for a new version by itself.' : 'Saved. The app looks only when you ask.'
      },
      (err) => failureWords(err, 'That could not be saved, so nothing changed. Try again.'),
      'auto',
    )
  }
  const said = found ? found.error || [found.said, found.newer ? found.how : ''].filter(Boolean).join(' ') : s?.last?.message || 'It asks where the new versions are published, and downloads nothing.'
  const rows = i ? facts(i) : []
  return (
    <SettingsFrame on="About" {...headline(i, s, found)} actions={i && <CopyIt text={rows.map(([k, v]) => `${k}: ${v}`).join('\n')}>Copy all of this</CopyIt>}>
      <Ready state={setting.state} what="the settings of the updates" rows={3} onRetry={() => void setting.reload()}>
        {(d) => (
          <div className="st-rows">
            {d.desktop && !d.offline && (
              <Setting label="Look for new versions by itself" hint="It tells you when there is one." error={problemOf(w.note, 'auto')}>
                <Switch quiet label="Look for new versions by itself" checked={d.auto} disabled={w.busy} onChange={auto} />
              </Setting>
            )}
            {!d.offline && (
              <Setting label="Look for a new version" hint={<span role="status">{said}</span>} error={problemOf(w.note, 'look')}>
                {found?.newer && found.url && <Out to={found.url}>Download it</Out>}
                <Button icon="refresh" disabled={w.busy} onClick={look}>
                  {w.busy ? 'Looking…' : 'Look now'}
                </Button>
              </Setting>
            )}
            {found?.notesUrl && (
              <Setting label="What is new" hint={`What ${found.latest || 'the newest version'} brings.`}>
                <Out to={found.notesUrl}>Read it</Out>
              </Setting>
            )}
            <Setting
              label="Keep a safe copy"
              hint={
                <>
                  Projects, chats and settings in one file, without your keys. Run <code className="st-code">{BACKUP}</code> in a terminal; it goes into the folder backups of the data folder, and the app may stay open.
                </>
              }
            >
              <CopyIt look="outline" text={BACKUP}>
                Copy the command
              </CopyIt>
            </Setting>
          </div>
        )}
      </Ready>
      <Part title="This computer" end={i?.dataDir && <CopyIt text={i.dataDir}>Copy the path of the data folder</CopyIt>}>
        <Ready state={info.state} what="the facts of the app" onRetry={() => void info.reload()}>
          {() => <KeyValue width={150} rows={rows.slice(1).map(([k, v]) => [k, v] as const)} />}
        </Ready>
      </Part>
      <Said note={w.note} />
    </SettingsFrame>
  )
}
