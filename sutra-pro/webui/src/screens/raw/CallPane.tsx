import { useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { saveBlob } from '../../api/download'
import { countMatches } from '../../api/rawchat'
import type { LiveAgent, RawCall, RawCallFull } from '../../api/rawchat'
import type { TranscriptResume } from '../../api/sessionFeed'
import { copyText } from '../../api/teamExports'
import { resumeCommand } from '../../components/session/format'
import { Button, IconButton } from '../../components/ui/Button'
import { Mark } from '../../components/ui/Mark'
import { Nothing } from '../../components/ui/States'
import { Seg, Tabs } from '../../components/ui/controls'
import { useSaid } from '../../components/ui/useSaid'
import { Wf } from '../../components/ui/lists'
import { CallerSign } from './CallerSign'
import { Lines } from './Lines'
import type { Names } from './useNames'
import { callerOf, facts, headOf, made, shortClock } from './words'
import type { Caller } from './words'

/** The head of what is open: whose it is, what it is, and whether the one call or the whole session is shown. */
export function PaneHead({ who, title, sub, whole, onWhole, onBack, live }: { who: Caller; title: string; sub: ReactNode; whole: boolean; onWhole: (on: boolean) => void; onBack: () => void; live?: boolean }): ReactElement {
  return (
    <header className="rc-head">
      <IconButton icon="back" label="All calls" className="rc-back" onClick={onBack} />
      <CallerSign who={who} size={30} live={live} />
      <div className="k-gr">
        <h2 className="k-t14 k-b6 k-ell" title={title}>
          {title}
        </h2>
        <p className="k-t13 k-m k-ell">{sub}</p>
      </div>
      <Seg small label="What to show" value={whole ? 'session' : 'call'} onChange={(v) => onWhole(v === 'session')} options={[{ value: 'call', label: 'This call' }, { value: 'session', label: 'Whole session' }]} />
    </header>
  )
}

/** Whose call it is, for the line under the title. */
export const Whose = ({ who }: { who: Caller }): ReactElement => (who.tag ? <Wf tag={who.tag} name={who.flow} /> : <>{who.name}</>)

const Facts = ({ who, call }: { who: Caller; call: RawCall }): ReactElement => (
  <>
    <Whose who={who} />, {[shortClock(call.t), facts(call)].filter(Boolean).join('. ')}
  </>
)

type PartKey = 'reply' | 'prompt' | 'system' | 'read'
const PARTS: ReadonlyArray<{ key: PartKey; label: string; none: string }> = [
  { key: 'reply', label: 'Reply', none: 'There is no reply. The call broke off, or its answer was empty.' },
  { key: 'prompt', label: 'Prompt', none: 'Nothing was asked in words.' },
  { key: 'system', label: 'Standing instructions', none: 'This call had no standing instructions.' },
  { key: 'read', label: 'What the app read', none: 'The app took this reply as plain text and read no fields out of it.' },
]

/** One call, word for word: the reply, what was asked, what the agent is always told, and what the app read out of the reply. */
export function CallPane({ call, names, needle, resume, head }: { call: RawCallFull; names: Names; needle: string; resume: () => Promise<TranscriptResume | null>; head: (title: string, sub: ReactNode, who: Caller) => ReactNode }): ReactElement {
  const text: Record<PartKey, string> = { reply: call.raw, prompt: call.prompt, system: call.system, read: call.parsed }
  const found = (k: PartKey): number => (needle ? countMatches(text[k], needle) : 0)
  const [chosen, setChosen] = useState<PartKey | null>(null)
  // the part that has the words that were looked for opens by itself
  const on = chosen ?? PARTS.find((p) => found(p.key) > 0)?.key ?? 'reply'
  const part = PARTS.find((p) => p.key === on)!
  const { said, say } = useSaid()
  const copy = async (what: string, done: string): Promise<void> => say((await copyText(what)) ? done : 'The browser did not let it be copied.')
  const terminal = async (): Promise<void> => {
    try {
      const at = await resume()
      if (at) await copy(resumeCommand(at.cwd, at.session_id), 'The command is copied. Paste it in a terminal.')
      else say('This session is not on this computer any more.')
    } catch {
      say('Sutra Pro did not answer. Try it again.')
    }
  }
  const who = callerOf(call.fn, names)
  const hits = PARTS.reduce((n, p) => n + found(p.key), 0)
  return (
    <>
      {head(headOf({ ...call, replyPreview: call.raw }, names), <Facts who={who} call={call} />, who)}
      <div className="rc-parts">
        <Tabs label="Parts of the call" on={on} onPick={setChosen} items={PARTS.map((p) => ({ key: p.key, label: p.label, count: found(p.key) || undefined }))} />
        <span className="k-gr" />
        <IconButton icon="copy" label="Copy" disabled={!text[on]} onClick={() => void copy(text[on], `${part.label}: copied.`)} />
        <IconButton icon="download" label="Download" disabled={!text[on]} onClick={() => saveBlob(new Blob([text[on]], { type: 'text/plain' }), `call-${call.id}-${on}.txt`)} />
        {call.session && (
          <Button look="ghost" icon="term" title="Copies the command that opens this session of Claude in a terminal" onClick={() => void terminal()}>
            Open in Claude Code
          </Button>
        )}
      </div>
      {on === 'read' && call.reason && (
        <p className="rc-why k-t14 k-f2 k-wrap">
          <b className="k-b6">Why:</b> {call.reason}
        </p>
      )}
      {text[on] ? <Lines key={on} label={part.label} text={text[on]} needle={needle} /> : <Nothing left title={part.none} />}
      <footer className="rc-foot k-t13 k-m">
        <Mark state={call.parsed ? 'done' : call.raw ? 'off' : 'bad'} size={14} />
        <span className="k-gr">{call.parsed ? 'The app could read this reply.' : call.raw ? 'The app took this reply as plain text.' : 'No reply came back.'}</span>
        {needle && (
          <span role="status">
            “{needle}” {hits === 1 ? 'once' : `${hits.toLocaleString('en-US')} times`}
          </span>
        )}
        <span className="k-num">{[made(call), `Call ${call.id}`, call.step !== null && `step ${call.step}${call.cycle ? `.${call.cycle}` : ''}`, call.atom && `part ${call.atom.replace('W-', 'W').replace('.a', '.')}`].filter(Boolean).join(', ')}</span>
      </footer>
      {said}
    </>
  )
}

/** A call that the app counted and did not write down: who made it, when, and what it cost. */
export function UnkeptPane({ call, names, head }: { call: RawCall; names: Names; head: (title: string, sub: ReactNode, who: Caller) => ReactNode }): ReactElement {
  const who = callerOf(call.fn, names)
  return (
    <>
      {head(headOf(call, names), <Facts who={who} call={call} />, who)}
      <Nothing left title="Its words were not kept" text={call.ok ? 'The app kept who made this call, when, and what it cost. What was asked and answered was not written down.' : 'This call broke off before its answer was whole. The app kept who made it, when, and what it cost.'} />
      <footer className="rc-foot k-t13 k-m">
        <Mark state={call.ok ? 'off' : 'bad'} size={14} />
        <span className="k-gr">{call.ok ? 'It is counted in what the run cost.' : 'It is counted in what the run cost, as far as it came.'}</span>
        <span className="k-num">{made(call)}</span>
      </footer>
    </>
  )
}

/** An agent that writes now: its answer so far, and how it goes on. */
export function WritingPane({ agent, who, needle }: { agent: LiveAgent; who: Caller; needle: string }): ReactElement {
  return (
    <>
      {agent.text ? <Lines label="The reply so far" text={agent.text} needle={needle} follow /> : <Nothing left title="No word yet" text={`${who.name} has the question and thinks.`} />}
      <footer className="rc-foot k-t13 k-m">
        <Mark state="live" size={14} />
        <span className="k-gr">{agent.tool ? `It writes, and uses ${agent.tool} now.` : 'It writes now.'}</span>
      </footer>
    </>
  )
}
