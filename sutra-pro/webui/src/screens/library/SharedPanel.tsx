import type { ReactElement } from 'react'
import { SHARE_KIND_WORDS, safeGithub } from '../../api/sharedLibrary'
import type { SentRun, SharedItem, SharedStatus } from '../../api/sharedLibrary'
import { Button } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { Mark } from '../../components/ui/Mark'
import { SidePanel } from '../../components/ui/Page'
import { Waiting } from '../../components/ui/States'
import { when } from '../../lib/when'
import { Part } from './pieces'
import { several } from '../../lib/words'

/** When this computer looked last, and what came of it. */
export function lookedWords(s: SharedStatus): string {
  const at = when(s.lastOk)
  if (s.error) return `${s.error}${at ? ` It worked last ${at}.` : ''}`
  if (!at) return 'It has not been looked at yet.'
  return `Last looked ${at}: ${s.counts.taken === 0 ? 'nothing is taken from it.' : `${several(s.counts.taken, 'thing')} here ${s.counts.taken === 1 ? 'comes' : 'come'} from it.`}`
}

const Item = ({ item }: { item: SharedItem }): ReactElement => (
  <li>
    <Mark state={item.state === 'taken' ? 'done' : item.state === 'refused' ? 'bad' : 'next'} size={15} />
    <span className="k-gr">
      <span className="k-wrap">{item.name}</span>
      <span className="k-t13 k-m lb-line k-wrap">{[SHARE_KIND_WORDS[item.kind] ?? item.kind, item.version ? `version ${item.version}` : '', item.author ? `from ${item.author}` : '', item.why].filter(Boolean).join(', ')}</span>
    </span>
  </li>
)

const sentWords = (run: SentRun): string => {
  if (!run.ok) return 'Nothing of one run'
  if (!run.byHand) return `${several(run.sent.length, 'template')} of one run`
  return run.sent.map((i) => [i.name, i.version ? `version ${i.version}` : ''].filter(Boolean).join(', ')).join('; ')
}

const Sent = ({ run }: { run: SentRun }): ReactElement => {
  const link = safeGithub(run.pr)
  return (
    <li>
      <Mark state={run.ok ? 'done' : 'off'} size={15} />
      <span className="k-gr">
        <span className="k-wrap">{sentWords(run)}</span>
        <span className="k-t13 k-m lb-line k-wrap">{[when(run.at), run.ok ? run.note : run.refusal, run.skipped ? `${run.skipped} left out` : '', !link && run.branch ? `branch ${run.branch}` : ''].filter(Boolean).join(', ')}</span>
        {link && (
          <a className="k-lk blue k-t13" href={link} target="_blank" rel="noopener noreferrer">
            Follow it on GitHub <Icon name="open" size={12} />
          </a>
        )}
      </span>
    </li>
  )
}

/** The library that everyone who uses Sutra shares: what was taken from it, what is only there to look at, what was not taken and why, and what went
 *  there from this computer. `failed`: the last look had no answer. */
export function SharedPanel({ data, syncing, failed, onLook, onClose }: { data: SharedStatus; syncing: boolean; failed: boolean; onLook: () => void; onClose: () => void }): ReactElement {
  const group = (title: string, state: SharedItem['state']): ReactElement | null => {
    const items = data.items.filter((i) => i.state === state)
    return items.length === 0 ? null : (
      <Part title={title} end={items.length}>
        <ul className="lb-list k-t14">
          {items.map((i) => (
            <Item key={`${i.kind}.${i.key}.${i.version}`} item={i} />
          ))}
        </ul>
      </Part>
    )
  }
  const sent = [...data.sent].reverse()
  return (
    <SidePanel label="The shared library" title="The shared library" sign={<Icon name="users" size={16} />} onClose={onClose}>
      <div className="k-col lb-part">
        <p className={`k-t14 ${!syncing && (failed || data.error) ? 'k-bad' : 'k-f2'}`} role="status">
          {syncing ? 'Looking for what is new.' : failed ? `It could not be looked at just now. ${lookedWords(data)}` : lookedWords(data)}
        </p>
        {!syncing && (failed || data.error) && (
          <div>
            <Button icon="refresh" onClick={onLook}>
              Try again
            </Button>
          </div>
        )}
      </div>
      {syncing && data.items.length === 0 && <Waiting rows={3} label="Looking for what is new" />}
      {group('Taken', 'taken')}
      {group('To look at', 'shared')}
      {group('Not taken', 'refused')}
      <Part title="What you passed on" end={sent.length > 0 ? sent.length : undefined}>
        {sent.length > 0 && (
          <ul className="lb-list k-t14">
            {sent.map((r, i) => (
              <Sent key={`${r.run}.${i}`} run={r} />
            ))}
          </ul>
        )}
        {!data.afterRun ? (
          <p className="k-t14 k-m">Nothing goes there by itself. Open a template you made and press Pass on: you read what is sent before it leaves.</p>
        ) : (
          sent.length === 0 && <p className="k-t14 k-m">The templates a run makes are sent for review when it ends. No run has ended since that was turned on.</p>
        )}
      </Part>
    </SidePanel>
  )
}
