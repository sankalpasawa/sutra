import type { ReactElement } from 'react'
import { DiffView } from './DiffView'
import { OpenLine } from './OpenLine'
import { deedOf } from './deeds'
import type { ToolBlock, ToolOutput } from './sessionModel'

const CUT = 'Part of this was cut because it is very long.'

function pretty(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2) ?? ''
  } catch {
    return String(value)
  }
}

/** What came back: its words, and what went to the error stream beside them. */
export function Output({ output, command }: { output: ToolOutput; command?: string }): ReactElement {
  const head = command ? `$ ${command}` : ''
  return (
    <>
      <pre className={`as-code${output.isError && !command ? ' k-bad' : ''}`} data-out="stdout">
        {head && <b className="k-b6">{head}</b>}
        {head && output.text !== '' && '\n'}
        {output.text || (output.stderr === '' && !head && 'Nothing came back.')}
      </pre>
      {output.stderr !== '' && (
        <pre className="as-code k-bad" data-out="stderr">
          {output.stderr}
        </pre>
      )}
    </>
  )
}

/** One thing that an agent did, as a line in words. It opens to what it wrote or asked for, and to what came back. */
export function ToolLine({ tool }: { tool: ToolBlock }): ReactElement {
  const deed = deedOf(tool)
  const command = deed.code ? (tool.summary || undefined) : undefined
  // what a change or a command says of itself is all there is to its input; anything else is shown as it was asked
  const asked = tool.input === undefined || tool.diff || command ? '' : pretty(tool.input)
  const none = tool.status === 'running' ? 'Nothing has come back yet.' : (tool.note ?? 'What came back was not written down.')
  return (
    <OpenLine
      icon={deed.icon}
      head={
        <>
          {deed.verb} {deed.code ? <code>{deed.what}</code> : deed.what}
        </>
      }
      sub={deed.sub}
      bad={deed.bad}
      title={deed.what}
      state={tool.status}
    >
      {() => (
        <>
          {asked && (
            <pre className="as-code" data-in>
              {asked}
            </pre>
          )}
          {tool.diff && <DiffView diff={tool.diff} />}
          {tool.output && (!tool.diff || tool.output.isError || tool.output.stderr !== '') && <Output output={tool.output} command={command} />}
          {!tool.output && command && <pre className="as-code">{`$ ${command}`}</pre>}
          {!tool.output && <p className="as-note">{none}</p>}
          {tool.cut && <p className="as-note">{CUT}</p>}
        </>
      )}
    </OpenLine>
  )
}

/** Something that came back for a call that stands before the part that is loaded. */
export const OrphanLine = ({ output, cut }: { output: ToolOutput; cut: boolean }): ReactElement => (
  <OpenLine icon="back" head="What came back" sub={output.isError ? 'failed' : 'for something that it did before'} bad={output.isError}>
    {() => (
      <>
        <Output output={output} />
        {cut && <p className="as-note">{CUT}</p>}
      </>
    )}
  </OpenLine>
)
