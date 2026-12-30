import { useState } from 'react'
import type { FormEvent, ReactElement } from 'react'
import { ApiError } from '../../../api/client'
import { addMemoryLine, deleteMemoryLine, putMemory, setMemoryEnabled } from '../../../api/projectContext'
import type { Memory, MemoryEntry } from '../../../api/projectContext'
import { Button } from '../../../components/ui/Button'
import { Switch } from '../../../components/ui/controls'
import { Title } from '../../../components/ui/lists'
import { day } from '../../../lib/when'
import { KnownRow } from './KnownRow'

const FROM: Readonly<Record<string, string>> = { run: 'from a run', chat: 'from the chat', owner: 'you wrote it', history: 'from an earlier run' }
const says = (e: MemoryEntry): string => [FROM[e.source] ?? '', day(e.at), e.on ? '' : 'switched off'].filter(Boolean).join(', ')

/** What the team remembers from one request to the next, where each line is from, and a line of your own. */
export function KnowsMemory({ deptId, memory, reload }: { deptId: string; memory: Memory; reload: () => void }): ReactElement {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [line, setLine] = useState('')

  async function run(act: () => Promise<unknown>): Promise<boolean> {
    setBusy(true)
    setError('')
    try {
      await act()
      return true
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409 ? 'The list was changed in another window. Here it is as it is now.' : err instanceof Error && err.message ? err.message : 'That did not work. Try again.')
      return false
    } finally {
      setBusy(false)
      reload()
    }
  }
  /** The whole list with one line changed: the server takes it as a whole, and refuses it when the list moved on meanwhile. */
  const change = (n: number, to: Partial<Pick<MemoryEntry, 'text' | 'on'>>): Promise<boolean> =>
    run(() => putMemory(deptId, memory.entries.map((e) => ({ n: e.n, text: e.text, on: e.on, ...(e.n === n ? to : {}) })), memory.rev))
  const add = (e: FormEvent): void => {
    e.preventDefault()
    const text = line.trim()
    if (text) void run(() => addMemoryLine(deptId, text)).then((ok) => ok && setLine(''))
  }

  return (
    <section aria-label="What it remembers">
      <Title n={memory.entries.length || undefined} end={<Switch small label="Remember" title="Off: nothing is remembered, and nothing of this goes along." checked={memory.enabled} disabled={busy} onChange={(on) => void run(() => setMemoryEnabled(deptId, on))} />}>
        What it remembers
      </Title>
      {error && (
        <p className="k-t13 k-bad" role="alert">
          {error}
        </p>
      )}
      {memory.entries.length === 0 ? (
        <p className="kn-none">Nothing yet. The team writes down here what it learns.</p>
      ) : (
        <ul className="kn-rows">
          {memory.entries.map((e) => (
            <KnownRow
              key={e.n}
              text={e.text}
              sub={says(e)}
              on={e.on && memory.enabled}
              busy={busy || !memory.enabled}
              edit="Change"
              remove="Forget"
              max={memory.entryChars}
              onSwitch={(on) => void change(e.n, { on })}
              onText={(text) => change(e.n, { text })}
              onRemove={() => void run(() => deleteMemoryLine(deptId, e.n))}
            />
          ))}
        </ul>
      )}
      {memory.enabled && memory.entries.length < memory.maxEntries && (
        <form className="k-row kn-add" onSubmit={add}>
          <input className="k-in" aria-label="Something to remember" placeholder="Something to remember" value={line} maxLength={memory.entryChars} onChange={(e) => setLine(e.target.value)} />
          <Button type="submit" disabled={busy || line.trim() === ''}>
            Add
          </Button>
        </form>
      )}
    </section>
  )
}
