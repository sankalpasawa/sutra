import type { ReactElement } from 'react'
import type { TranscriptResume } from '../../api/sessionFeed'
import { copyText } from '../../api/teamExports'
import { Button, IconButton } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Seg } from '../ui/controls'
import { useSaid } from '../ui/useSaid'
import { NOT_COPIED, openInClaude } from './openInClaude'

export type SessionMode = 'conversation' | 'raw' | 'terminal'
const LOOKS: ReadonlyArray<{ value: SessionMode; label: string }> = [
  { value: 'conversation', label: 'Conversation' },
  { value: 'raw', label: 'Raw lines' },
  { value: 'terminal', label: 'Terminal' },
]
const COPIED: Record<SessionMode, string> = { conversation: 'The conversation is copied.', raw: 'The raw lines are copied, one record on each line.', terminal: 'What the terminal shows is copied.' }

/** The three looks of a session, and what can be done with it: copy what is shown, download its record, go on with it in Claude Code. */
export function SessionBar({ mode, onMode, text, download, resume, narrow }: { mode: SessionMode; onMode: (mode: SessionMode) => void; text: () => string; download: string | null; resume: (() => Promise<TranscriptResume | null>) | null; narrow: boolean }): ReactElement {
  const { said, say } = useSaid()
  const open = (): void => {
    if (resume) void openInClaude(resume).then(say)
  }
  const what = 'Copies the command that opens this session in a terminal'
  return (
    <div className="as-tools">
      <Seg small label="How to show it" value={mode} onChange={onMode} options={LOOKS} />
      <span className="as-acts">
        <IconButton icon="copy" label="Copy" disabled={!download} onClick={() => void copyText(text()).then((ok) => say(ok ? COPIED[mode] : NOT_COPIED))} />
        {download && (
          <a className="iconbtn" href={download} download="session.jsonl" aria-label="Download" title="Download">
            <Icon name="download" size={16} />
          </a>
        )}
        {resume &&
          (narrow ? (
            <IconButton icon="term" label="Open in Claude Code" title={`Open in Claude Code. ${what}`} onClick={open} />
          ) : (
            <Button look="ghost" icon="term" title={what} onClick={open}>
              Open in Claude Code
            </Button>
          ))}
      </span>
      {said}
    </div>
  )
}
