import { useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { fetchOpsInfo } from '../../api/logs'
import { fileSize } from '../../lib/words'
import type { OpsInfo } from '../../api/logs'
import { fetchSafeCopy, makeSafeCopy } from '../../api/safeCopy'
import type { SafeCopy } from '../../api/safeCopy'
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
import { Part, problemOf, Ready, Said, Setting } from '../../components/ui/settings'
import { SettingsFrame } from '../../components/ui/SettingsFrame'

/** The states of the last look that say a newer version is there (sutra_app/ops/update_state.py). */
const NEWER = ['available', 'downloading', 'ready', 'tell_only', 'installing']

const loaded = <T,>(s: Loaded<T>): T | null => (s.status === 'ready' ? s.data : null)

const onDay = (at: string | number, now: Date): string => (day(at, now) === 'today' ? `today at ${when(at, now)}` : when(at, now))
/** Pure: when the last safe copy was made, and where the copies are. */
const IN_IT = 'Chats, settings and the records of your runs in one file, without your keys.'
const copyWords = (c: SafeCopy | null, now: Date = new Date()): string => (c ? `The last one is from ${onDay(c.at, now)} (${fileSize(c.bytes)}). The newest 7 are kept, in the folder backups of the data folder.` : 'There is none yet.')
/** Pure: when it last looked for a newer version, in words. */
export function lookedWords(s: UpdateSetting | null, now: Date = new Date()): string {
  const at = s?.last?.at ?? null
  if (at === null) return 'It has not looked for a newer one yet.'
  return `Looked for a newer one ${onDay(at, now)}.`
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
  ['Database', `${i.schema === null ? 'not known' : `version ${i.schema}`}${i.schema !== null && i.schemaExpected !== null && i.schema !== i.schemaExpected ? `, and the app expects ${i.schemaExpected}` : ', in order'}, ${fileSize(i.dbBytes)}`],
  ['Free on the disk', fileSize(i.freeBytes)],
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
  const copy = useLiveData(fetchSafeCopy)
  const maker = useWriter()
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
  const makeCopy = (): void => {
    void maker.run(
      makeSafeCopy,
      () => {
        void copy.reload()
        return 'The copy is made.'
      },
      (err) => failureWords(err, 'The copy could not be made. Look at the free room on the disk, then try again.', { 409: 'A copy is being made already.' }),
    )
  }
  const looked = s?.last?.state === 'up_to_date' && s.last.at !== null ? onDay(s.last.at, new Date()) : ''
  const said = found
    ? found.error || (found.newer ? [found.said, found.how].filter(Boolean).join(' ') : 'Just now: nothing newer.')
    : looked
      ? `${looked[0]!.toUpperCase()}${looked.slice(1)}: nothing newer.`
      : s?.last?.message || 'It asks where the new versions are published, and downloads nothing.'
  const rows = i ? facts(i) : []
  const last = loaded(copy.state)
  const news = (found?.newer && found.notesUrl) || s?.notesUrl
  return (
    <SettingsFrame on="About" {...headline(i, s, found)} actions={i && <CopyIt text={rows.map(([k, v]) => `${k}: ${v}`).join('\n')}>Copy all of this</CopyIt>}>
      <Ready state={setting.state} what="the settings of the updates" rows={3}>
        {(d) => (
          <div className="st-rows">
            {d.desktop && !d.offline && (
              <Setting label="Look for new versions by itself" hint={d.tellsOnly ? 'It tells you when there is one. This copy of the app cannot fetch it by itself.' : 'It fetches a new version too, and asks before it restarts. A restart stops the teams at work, and you can let each one go on afterwards.'} error={problemOf(w.note, 'auto')}>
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
            {news && (
              <Setting label="What is new" hint={found?.newer && `What ${found.latest || 'the newest version'} brings.`}>
                <Out to={news}>Read it</Out>
              </Setting>
            )}
            <Setting
              label="Keep a safe copy"
              hint={
                <>
                  {IN_IT} {copy.state.status === 'ready' && copyWords(copy.state.data)}
                  <br />
                  The folders of your projects are not in it: copy them yourself.{' '}
                  <Link className="k-lk blue" to="/settings?group=workdir">
                    See the folders
                  </Link>
                </>
              }
              error={problemOf(maker.note)}
            >
              <Button icon="download" disabled={maker.busy} onClick={makeCopy}>
                {maker.busy ? 'Making it…' : 'Make one'}
              </Button>
            </Setting>
            {last && (
              <Setting label="Bring a copy back" hint="Close the app, then run the command in a terminal. What is here now is moved aside, not deleted.">
                <CopyIt text={last.restore} look="outline">
                  Copy the command
                </CopyIt>
              </Setting>
            )}
          </div>
        )}
      </Ready>
      <Part title="This computer" end={i?.dataDir && <CopyIt text={i.dataDir}>Copy the path of the data folder</CopyIt>}>
        <Ready state={info.state} what="the facts of the app">
          {() => <KeyValue width={150} rows={rows.slice(1).map(([k, v]) => [k, v] as const)} />}
        </Ready>
      </Part>
      <Said note={w.note} />
      <Said note={maker.note} />
    </SettingsFrame>
  )
}
