import type { ReactElement } from 'react'
import { useState } from 'react'
import { newRun, startFromRun } from '../../api/startFrom'
import type { TaskOut } from '../../api/startFrom'
import { Button } from '../../components/ui/Button'
import { errorWords } from '../../hooks/useNeedsAnswers'
import { useGate } from '../start/useGate'

/** A new run of the same project: from this result with a change, or without looking back. */
export function Again({ deptId, deptName, taskId, onStarted }: { deptId: string; deptName: string; taskId: string; onStarted: (words: string) => void }): ReactElement {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  const { pass, gate } = useGate()
  const words = text.trim()
  const start = async (act: () => Promise<TaskOut>): Promise<void> => {
    if (!words || busy) return
    setBusy(true)
    setRefused('')
    try {
      if (!(await pass())) return
      const { status } = await act()
      setText('')
      onStarted(status === 'queued' ? `${deptName} starts it as soon as the work before it is over.` : `${deptName} is at work again.`)
    } catch (err) {
      setRefused(errorWords(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="k-cd at-again" aria-label="Start again from this">
      <h3 className="k-t14 k-b6">Start again from this</h3>
      <textarea className="k-in" rows={2} value={text} disabled={busy} aria-label="What should be different" placeholder="What should be different" onChange={(e) => setText(e.target.value)} />
      {refused && (
        <p className="k-bad k-t13" role="alert">
          {refused}
        </p>
      )}
      <div className="k-row at-acts">
        <span className="k-t13 k-m k-gr">The team reads the last result first.</span>
        <Button look="ghost" disabled={busy || !words} title="A new run that takes nothing over" onClick={() => void start(() => newRun(deptId, words))}>
          Start without it
        </Button>
        <Button disabled={busy || !words} onClick={() => void start(() => startFromRun(deptId, taskId, words))}>
          {busy ? 'Starting…' : 'Start'}
        </Button>
      </div>
      {gate}
    </section>
  )
}
