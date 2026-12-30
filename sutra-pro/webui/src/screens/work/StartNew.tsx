import type { ReactElement } from 'react'
import { useState } from 'react'
import { newRun } from '../../api/startFrom'
import { REQUEST_MAX } from '../../api/work'
import type { WorkItem } from '../../api/work'
import { Button } from '../../components/ui/Button'
import { errorWords } from '../../hooks/useNeedsAnswers'
import { emptyBox, useKept } from '../../lib/keptRequest'
import { useGate } from '../start/useGate'

/** Work that stopped, asked for once more from the first step: your request stands here to be changed, and what you change is kept until it is sent. */
export function StartNew({ item, onStarted }: { item: WorkItem; onStarted: (words: string) => void }): ReactElement {
  const cut = item.request.length >= REQUEST_MAX // the list has only the beginning of it, and half a request is never sent
  const box = `new-${item.key}`
  const [text, setText] = useKept(box, 'words', cut ? '' : item.request)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  const { pass, gate } = useGate()
  const words = text.trim()
  const start = async (): Promise<void> => {
    setBusy(true)
    setRefused('')
    try {
      if (!(await pass())) return
      const { status } = await newRun(item.dept, words)
      emptyBox(box)
      onStarted(status === 'queued' ? `${item.team} starts it as soon as the work before it is over.` : `${item.team} is at work again.`)
    } catch (err) {
      setRefused(errorWords(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="k-cd wk-new" aria-label="Start it new">
      <textarea className="k-in" rows={3} value={text} disabled={busy} aria-label="What you want" placeholder={cut ? 'Your request is too long to stand here. Write it once more' : 'What you want'} onChange={(e) => setText(e.target.value)} />
      {refused && (
        <p className="k-bad k-t13" role="alert">
          {refused}
        </p>
      )}
      <div className="k-row wk-acts">
        <span className="k-t13 k-m k-gr">From the first step, without what was built.</span>
        <Button disabled={busy || !words} onClick={() => void start()}>
          {busy ? 'Starting…' : 'Start'}
        </Button>
      </div>
      {gate}
    </section>
  )
}
