import type { ReactElement, ReactNode } from 'react'
import { useDisclosure } from '../../hooks/useDisclosure'
import { CopyButton } from '../ui/CopyButton'
import { Icon } from '../ui/Icon'
import type { IconName } from '../ui/Icon'
import { DiffView } from './DiffView'
import { fmtDuration } from './format'
import type { ToolBlock, ToolKind, ToolOutput, ToolStatus } from './sessionModel'

const SIGN: Record<ToolKind, IconName> = { read: 'file', edit: 'pen', run: 'term', search: 'search', web: 'globe', other: 'wand' }

const STATUS_WORDS: Record<ToolStatus, string> = {
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  interrupted: 'Interrupted',
  unloaded: 'Not loaded',
  unknown: 'Not logged',
}

/** What the card says about how the call ended: a spinner while it runs, the word otherwise. */
function Status({ status }: { status: ToolStatus }): ReactElement {
  return (
    <span className={`as-status as-status-${status}`}>
      {status === 'running' && <span className="as-spin" aria-hidden="true" />}
      {STATUS_WORDS[status]}
    </span>
  )
}

function prettyJson(value: unknown): string {
  try {
    const out = JSON.stringify(value, null, 2)
    return out === undefined ? '' : out
  } catch {
    return String(value)
  }
}

const CUT_NOTICE = 'Part of this was cut because it is very long. The full text is in Raw.'

function Section({ title, copy, children }: { title: string; copy?: string; children: ReactNode }): ReactElement {
  return (
    <div className="as-section">
      <div className="as-section-head">
        <span className="as-section-title">{title}</span>
        {copy !== undefined && <CopyButton label={title} value={copy} />}
      </div>
      {children}
    </div>
  )
}

/** The output of a call: Bash shows `$ command` and then its stdout; stderr is a second block; an error is tinted. */
function OutputBlocks({ tool, output }: { tool: ToolBlock; output: ToolOutput }): ReactElement {
  const command = tool.toolKind === 'run' && typeof (tool.input as { command?: unknown } | null)?.command === 'string' ? String((tool.input as { command: string }).command) : null
  const empty = output.text === '' && output.stderr === ''
  return (
    <>
      <pre className={`as-pre${output.isError ? ' as-out-error' : ''}`} data-out="stdout">
        {command !== null && <span className="as-cmd">{`$ ${command}`}</span>}
        {command !== null && output.text !== '' ? '\n' : ''}
        {output.text}
        {empty && command === null ? '(no output)' : ''}
      </pre>
      {output.stderr !== '' && (
        <>
          <div className="as-sub-label">stderr</div>
          <pre className="as-pre as-out-error" data-out="stderr">
            {output.stderr}
          </pre>
        </>
      )}
    </>
  )
}

/** One tool call as a collapsed card: kind badge, name, one-line argument, status, duration. Closed on first paint; it opens to
 *  Input, Output and (Edit, MultiEdit, Write) the change. */
export function ToolCard({ tool }: { tool: ToolBlock }): ReactElement {
  const d = useDisclosure()
  return (
    <div className={`as-tool as-kind-${tool.toolKind}${tool.status === 'failed' ? ' as-tool-failed' : ''}`} data-status={tool.status} data-open={d.open ? 'true' : 'false'}>
      <button type="button" className="as-row as-head" {...d.buttonProps}>
        <span className="as-badge" aria-hidden="true">
          <Icon name={SIGN[tool.toolKind]} size={14} />
        </span>
        <span className="as-main as-main-tool">
          <span className="as-tool-name">{tool.name || 'Tool'}</span>
          <span className="as-tool-sum trunc" title={tool.summary}>
            {tool.summary}
          </span>
        </span>
        <span className="as-end">
          <Status status={tool.status} />
          <span className="as-dur as-num">{fmtDuration(tool.durationMs)}</span>
          <span className="as-chev" aria-hidden="true">
            <Icon name="down" size={14} />
          </span>
        </span>
      </button>
      {d.open && (
        <div {...d.panelProps} className="as-panel-body">
          {tool.input !== undefined && (
            <Section title="Input" copy={prettyJson(tool.input)}>
              <pre className="as-pre" data-in>
                {prettyJson(tool.input)}
              </pre>
            </Section>
          )}
          <Section title="Output">
            {tool.output ? (
              <OutputBlocks tool={tool} output={tool.output} />
            ) : (
              <p className="as-note">{tool.note ?? (tool.status === 'running' ? 'No output yet.' : 'No output was recorded.')}</p>
            )}
            {tool.cut && <p className="as-note as-cut-note">{CUT_NOTICE}</p>}
          </Section>
          {tool.diff && (
            <Section title="Changes">
              <DiffView diff={tool.diff} />
            </Section>
          )}
        </div>
      )}
    </div>
  )
}

/** A result whose call is on an earlier page: a collapsed card of its own, never dropped. */
export function OrphanCard({ toolUseId, output, cut }: { toolUseId: string; output: ToolOutput; cut: boolean }): ReactElement {
  const d = useDisclosure()
  return (
    <div className={`as-tool as-orphan${output.isError ? ' as-tool-failed' : ''}`} data-open={d.open ? 'true' : 'false'}>
      <button type="button" className="as-row as-head" {...d.buttonProps}>
        <span className="as-badge" aria-hidden="true">
          <Icon name="back" size={14} />
        </span>
        <span className="as-main trunc" title={`Result of call ${toolUseId}`}>
          Result of call {toolUseId} <span className="as-faint">(the call is in an earlier page)</span>
        </span>
        <span className="as-end">
          <span className="as-chev" aria-hidden="true">
            <Icon name="down" size={14} />
          </span>
        </span>
      </button>
      {d.open && (
        <div {...d.panelProps} className="as-panel-body">
          <Section title="Output">
            <pre className={`as-pre${output.isError ? ' as-out-error' : ''}`}>{output.text === '' ? '(no output)' : output.text}</pre>
            {output.stderr !== '' && <pre className="as-pre as-out-error">{output.stderr}</pre>}
            {cut && <p className="as-note as-cut-note">{CUT_NOTICE}</p>}
          </Section>
        </div>
      )}
    </div>
  )
}
