import { useState } from 'react'
import type { ReactElement } from 'react'
import { noticesBody, saveAttentionPrefs } from '../../api/notices'
import { failureWords } from '../../api/settings'
import type { AttentionPrefs } from '../../api/notices'
import { Button } from '../../components/ui/Button'
import { Mark, Status } from '../../components/ui/Mark'
import { useAttentionPrefs, useWriter } from '../../hooks/useSettings'
import { useKept } from '../../lib/keptRequest'
import { headOf, Part, Ready, Said, SaveBar, Setting, ShortBox } from '../../components/ui/settings'
import { SettingsFrame } from '../../components/ui/SettingsFrame'

interface Form {
  start: string
  end: string
  nudges: string
}
const formOf = (p: AttentionPrefs): Form => ({ start: p.quietHours?.start ?? '', end: p.quietHours?.end ?? '', nudges: String(p.nudgesPerHour) })

const TIMES = ['never', 'at most once', 'at most twice', 'at most three times', 'at most four times', 'at most five times']

function headline(p: AttentionPrefs): { h1: string; sub: string } {
  const n = p.nudgesPerHour
  const done = n === 0 ? 'Finished work is not told.' : `Finished work is told ${TIMES[n] ?? `at most ${n} times`} an hour.`
  return { h1: 'You hear from Sutra when it needs you.', sub: `${done} ${p.quietHours ? `From ${p.quietHours.start} to ${p.quietHours.end} it is quiet.` : 'No hours are quiet.'}` }
}

/** Pure: what is changed and not saved, in one line. */
export function changedWords(now: Form, stored: Form): string {
  const out: string[] = []
  if (now.start !== stored.start || now.end !== stored.end) {
    if (!now.start && !now.end) out.push('No quiet hours')
    else if (!stored.start) out.push(`Quiet from ${now.start || '…'} to ${now.end || '…'}`)
    else if (now.start === stored.start) out.push(`Quiet until ${now.end || '…'} instead of ${stored.end}`)
    else if (now.end === stored.end) out.push(`Quiet from ${now.start || '…'} instead of ${stored.start}`)
    else out.push(`Quiet from ${now.start || '…'} to ${now.end || '…'} instead of ${stored.start} to ${stored.end}`)
  }
  if (now.nudges !== stored.nudges) out.push(`${now.nudges || '…'} finished in an hour instead of ${stored.nudges}`)
  return out.join('; ')
}

type Permission = 'granted' | 'denied' | 'default' | 'unsupported'
const permissionNow = (): Permission => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)

/** Whether this computer shows the notices: the answer you gave the browser or the app, and the way to give it. */
function OnThisComputer({ allowed, onAsk }: { allowed: Permission; onAsk: () => void }): ReactElement {
  const hint = allowed === 'denied' ? 'It was refused. Allow it in the settings of the system or of the browser.' : 'If it does not, they still stand under Attention.'
  return (
    <Setting label="This computer shows them" hint={hint}>
      {allowed === 'granted' ? (
        <Status state="done">allowed</Status>
      ) : allowed === 'default' ? (
        <Button icon="bell" onClick={onAsk}>
          Allow it
        </Button>
      ) : (
        <Status state="off">{allowed === 'denied' ? 'not allowed' : 'not possible here'}</Status>
      )}
    </Setting>
  )
}

/** Settings, Notices: what you hear of, how often, and the hours in which it is quiet. */
export function NoticesPage(): ReactElement {
  const res = useAttentionPrefs()
  const w = useWriter()
  const stored = res.state.status === 'ready' ? formOf(res.state.data) : null
  const [kept, keep] = useKept<Form | null>('settings', 'notices', null) // what is changed and not saved is still here when you come back
  const form = kept ?? stored ?? { start: '', end: '', nudges: '' }
  const [allowed, setAllowed] = useState(permissionNow)
  const [sent, setSent] = useState('')
  const max = res.state.status === 'ready' ? res.state.data.maxNudges : 10
  const changed = stored ? changedWords(form, stored) : ''
  const read = noticesBody(form, max)

  const change = (part: Partial<Form>): void => {
    if (w.note) w.say('info', '')
    keep({ ...form, ...part })
  }
  const ask = (): void => {
    void Notification.requestPermission().then(setAllowed, () => setAllowed(permissionNow()))
  }
  const example = (): void => {
    try {
      new Notification('Sutra', { body: 'This is how a notice looks. Nothing needs you.', tag: 'sutra-example' })
      setSent('Sent. If you saw nothing, your computer holds its notices back.')
    } catch {
      setSent('This computer did not show it.')
    }
  }
  const save = (): void => {
    if (!read.ok || !read.body) return w.say('error', read.error)
    const body = read.body
    void w.run(
      () => saveAttentionPrefs(body),
      (p) => {
        res.replace(p)
        keep(null)
        return 'Saved. It holds from now on.'
      },
      (err) => failureWords(err, 'That could not be saved, so the old hours hold. Try again.'),
    )
  }
  const wrong = w.note?.tone === 'error' ? read.field : undefined
  const foot = changed && (
    <SaveBar busy={w.busy} error={w.note?.tone === 'error' ? w.note.text : undefined} onUndo={() => (keep(null), w.say('info', ''))} onSave={save}>
      {changed}
    </SaveBar>
  )
  return (
    <SettingsFrame on="Notices" foot={foot} {...headOf(res.state, 'The notices could not be read.', headline)}>
      <Ready state={res.state} what="the notices">
        {() => (
          <>
            <div className="st-rows">
              <Setting label="Something needs you" hint="A question, a budget that is used up, a step only you may allow.">
                <span className="k-t14 k-m">always, at once</span>
              </Setting>
              <OnThisComputer allowed={allowed} onAsk={ask} />
              <Setting label="Something is finished" hint={`Never more than this in one hour. The rest stands under Attention. 0 is never, ${max} is the most.`}>
                <ShortBox label="Finished work, told in an hour" width={56} unit="in an hour" invalid={wrong === 'nudges'} value={form.nudges} onChange={(nudges) => change({ nudges })} />
              </Setting>
              <Setting label="Quiet from" hint="What needs you still stands under Attention. Leave both empty for no quiet hours.">
                <span className="st-line">
                  <ShortBox middle numeric={false} label="Quiet from" width={72} placeholder="22:00" invalid={wrong === 'quiet'} value={form.start} onChange={(start) => change({ start })} />
                  <span className="k-t14 k-m">to</span>
                  <ShortBox middle numeric={false} label="Quiet until" width={72} placeholder="07:00" invalid={wrong === 'quiet'} value={form.end} onChange={(end) => change({ end })} />
                </span>
              </Setting>
            </div>
            <Part
              title="This is how one looks"
              end={
                <Button icon="bell" disabled={allowed !== 'granted'} title={allowed === 'granted' ? undefined : 'Allow notices on this computer first'} onClick={example}>
                  Send me one
                </Button>
              }
            >
              <div className="k-cd no-card">
                <Mark state="ask" size={18} />
                <div className="k-gr">
                  <div className="k-t14 k-b6">Sutra</div>
                  <div className="k-t14 k-f2">This is how a notice looks. Nothing needs you.</div>
                  <div className="k-t12 k-m">now</div>
                </div>
              </div>
              {sent && (
                <p className="k-t13 k-m" role="status">
                  {sent}
                </p>
              )}
            </Part>
          </>
        )}
      </Ready>
      <Said note={w.note} />
    </SettingsFrame>
  )
}
