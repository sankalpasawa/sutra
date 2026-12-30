import type { ReactElement } from 'react'
import { useState } from 'react'
import { retryTask } from '../../api/attention'
import { newRun } from '../../api/startFrom'
import { REQUEST_MAX } from '../../api/work'
import type { WorkItem } from '../../api/work'
import { Button } from '../../components/ui/Button'
import { errorWords } from '../../hooks/useNeedsAnswers'
import { emptyBox, useKept } from '../../lib/keptRequest'
import { useGate } from '../start/useGate'

/** Work that stopped, asked for once more from the first step. Your request stands here to be changed, and what you change is kept until it is sent; as it was, it goes with its
 *  budget and its files. The list has only the beginning of a long one, and half a request is never sent: that one goes as it was. */
export function StartNew({ item, onStarted }: { item: WorkItem; onStarted: (words: string) => void }): ReactElement {
  const long = item.request.length >= REQUEST_MAX
  const box = `new-${item.key}`
  const [text, setText] = useKept(box, 'words', item.request)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState('')
  const { pass, gate } = useGate()
  const words = text.trim(), same = long || words === item.request.trim()
  const start = async (): Promise<void> => {
    setBusy(true)
    setRefused('')
    try {
      if (!(await pass())) return
      const { status } = await (same ? retryTask(item.id) : newRun(item.dept, words))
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
      {long ? (
        <p className="k-t14 k-f2">Your whole request goes to the team again, word for word. What should be different you can write to it as soon as it works.</p>
      ) : (
        <textarea className="k-in" rows={3} value={text} disabled={busy} aria-label="What you want" placeholder="What you want" onChange={(e) => setText(e.target.value)} />
      )}
      {refused && (
        <p className="k-bad k-t13" role="alert">
          {refused}
        </p>
      )}
      <div className="k-row wk-acts">
        <span className="k-t13 k-m k-gr">{same ? 'From the first step, with the same budget and files.' : 'From the first step, without what was built.'}</span>
        <Button disabled={busy || !words} onClick={() => void start()}>
          {busy ? 'Starting…' : 'Start'}
        </Button>
      </div>
      {gate}
    </section>
  )
}
