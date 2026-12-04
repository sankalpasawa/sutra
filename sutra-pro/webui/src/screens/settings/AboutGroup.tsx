import { useState } from 'react'
import type { ReactElement } from 'react'
import type { AppInfo } from '../../api/types'
import { checkForUpdate, saveUpdateSetting, UPDATE_REFUSED } from '../../api/updates'
import type { UpdateCheck } from '../../api/updates'
import { failureWords } from '../../api/settings'
import { useUpdateSetting, useWriter } from '../../hooks/useSettings'
import { Group, Switch, WriteLine } from './parts'

function lastCheckWords(last: { at: number | null; message: string } | null): string {
  if (!last) return 'Not checked yet.'
  const when = last.at ? new Date(last.at * 1000).toLocaleString() : ''
  return last.message ? `${last.message}${when ? ` (checked ${when})` : ''}` : when ? `Last checked ${when}.` : 'Checked.'
}

/** Check for updates: a manual button and the automatic-check toggle (GET/PUT /api/ops/update-setting,
 *  POST /api/ops/update-check). Shown only for the desktop build (a browser tab cannot update itself); offline it says
 *  so and makes no request. */
function Updates(): ReactElement | null {
  const res = useUpdateSetting()
  const w = useWriter()
  const [found, setFound] = useState<UpdateCheck | null>(null)
  const data = res.state.status === 'ready' ? res.state.data : null
  if (!data) return null
  if (!data.desktop) {
    return <p className="sg-hint">This is the Sutra Pro app’s own window. In a browser tab there is nothing to update here.</p>
  }

  const check = (): void => {
    setFound(null)
    void w.run(
      checkForUpdate,
      (c) => {
        setFound(c)
        void res.reload()
        return ''
      },
      (err) => failureWords(err, 'The update check could not be run. Try again.', UPDATE_REFUSED),
      'check',
    )
  }
  const setAuto = (on: boolean): void => {
    void w.run(
      () => saveUpdateSetting(on),
      (s) => {
        res.replace(s)
        return on ? 'Saved. Sutra Pro checks for updates by itself.' : 'Saved. Sutra Pro will not check on its own.'
      },
      (err) => failureWords(err, 'The setting could not be saved. Try again.'),
      'auto',
    )
  }

  return (
    <div className="set-updates">
      <h3 className="sg-sub">Updates</h3>
      {data.offline ? (
        <p className="sg-hint">The app runs offline, so it cannot check for updates: that would need the internet.</p>
      ) : (
        <>
          <div className="sg-row">
            <button type="button" className="btn primary sg-btn" disabled={w.busy} onClick={check}>
              {w.busy ? 'Checking…' : 'Check for updates'}
            </button>
            {found ? (
              <span className={`sg-status ${found.error ? 'error' : found.newer ? 'ok' : ''}`} role="status" aria-live="polite">
                {found.error || found.said}
                {found.newer && found.url && (
                  <>
                    {' '}
                    <a className="sg-link" href={found.url} target="_blank" rel="noreferrer noopener">
                      Download
                    </a>
                    {found.notesUrl && (
                      <>
                        {' · '}
                        <a className="sg-link" href={found.notesUrl} target="_blank" rel="noreferrer noopener">
                          Release notes
                        </a>
                      </>
                    )}
                  </>
                )}
              </span>
            ) : (
              <WriteLine note={w.note} target="check" />
            )}
          </div>
          {found?.newer && found.how && <p className="sg-hint">{found.how}</p>}
          <p className="sg-hint">{lastCheckWords(data.last)}</p>
          <Switch checked={data.auto} disabled={w.busy} label="Check for updates automatically" onChange={setAuto} />
          <WriteLine note={w.note} target="auto" />
        </>
      )}
    </div>
  )
}

/** About this app: the version, schema, data folder and network, plus the update check. */
export function AboutGroup({ appInfo, failed }: { appInfo: AppInfo | null; failed: boolean }): ReactElement {
  return (
    <Group id="about" title="About this app">
      {failed && (
        <div className="set-empty" role="alert">
          The app’s details could not be read right now.
        </div>
      )}
      <dl className="set-kv">
        <div>
          <dt>Version</dt>
          <dd>{appInfo ? appInfo.version : '—'}</dd>
        </div>
        <div>
          <dt>Database schema</dt>
          <dd>{appInfo ? `v${appInfo.schema}` : '—'}</dd>
        </div>
        <div>
          <dt>Connector</dt>
          <dd>{appInfo?.connector ?? '—'}</dd>
        </div>
        <div>
          <dt>Engine</dt>
          <dd>{appInfo?.engine ?? '—'}</dd>
        </div>
        <div>
          <dt>Data folder</dt>
          <dd className="set-mono">{appInfo?.dataDir || '—'}</dd>
        </div>
        <div>
          <dt>Network</dt>
          <dd>{appInfo ? (appInfo.offline ? 'Offline' : 'Online') : '—'}</dd>
        </div>
      </dl>
      <Updates />
    </Group>
  )
}
