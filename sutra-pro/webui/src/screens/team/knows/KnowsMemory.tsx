import { useState } from 'react'
import type { FormEvent, ReactElement } from 'react'
import { ApiError } from '../../../api/client'
import { addMemoryLine, deleteMemoryLine, putMemory, setMemoryEnabled } from '../../../api/projectContext'
import type { Memory, MemoryEntry } from '../../../api/projectContext'
import { Button } from '../../../components/ui/Button'
import { Switch } from '../../../components/ui/controls'
import { Title } from '../../../components/ui/lists'
import { useKept } from '../../../lib/keptRequest'
import { day } from '../../../lib/when'
import { clip } from '../../reports/words'
import { KnownRow } from './KnownRow'
import type { TakeOut } from './useTakeOut'

const FROM: Readonly<Record<string, string>> = { run: 'from a run', chat: 'from the chat', owner: 'you wrote it', history: 'from an earlier run' }
const says = (e: MemoryEntry): string => [FROM[e.source] ?? '', day(e.at), e.on ? '' : 'switched off'].filter(Boolean).join(', ')

const lineKey = (n: number): string => `line ${n}`

/** What the team remembers from one request to the next, where each line is from, and a line of your own. */
export function KnowsMemory({ deptId, memory, out, reload }: { deptId: string; memory: Memory; out: TakeOut; reload: () => void }): ReactElement {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [line, setLine] = useKept(`line-${deptId}`, 'text', '')
  const list = memory.entries.filter((e) => !out.gone.has(lineKey(e.n)))
  const refused = memory.entries.some((e) => lineKey(e.n) === out.refused?.key) ? out.refused?.why : ''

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
    // a full list makes room by dropping another line, so the one that was taken out goes first
    if (text) void run(async () => { await out.settle(); await addMemoryLine(deptId, text) }).then((ok) => ok && setLine((was) => (was === line ? '' : was)))
  }

  return (
    <section aria-label="What it remembers">
      <Title n={list.length || undefined} end={<Switch small label="Remember" title="Off: nothing is remembered, and nothing of this goes along." checked={memory.enabled} disabled={busy} onChange={(on) => void run(() => setMemoryEnabled(deptId, on))} />}>
        What it remembers
      </Title>
      {(error || refused) && (
        <p className="k-t13 k-bad" role="alert">
          {error || refused}
        </p>
      )}
      {list.length === 0 ? (
        <p className="kn-none">Nothing yet. The team writes down here what it learns.</p>
      ) : (
        <ul className="kn-rows">
          {list.map((e) => (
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
              onRemove={() => out.take({ key: lineKey(e.n), text: `“${clip(e.text, 80)}” is forgotten.`, send: () => deleteMemoryLine(deptId, e.n) })}
            />
          ))}
        </ul>
      )}
      {memory.enabled && list.length < memory.maxEntries && (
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
