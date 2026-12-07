import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { OPEN_FAILED, OPEN_LABEL, desktopOpener, fetchFilePath } from '../../api/openInApp'

type Said = { status: 'idle' } | { status: 'busy' } | { status: 'opened' } | { status: 'failed'; message: string }

/** The "Open in default app" action of a document's bar (D570): the file of a team's run, opened in the owner's own program for its type. It is drawn
 *  ONLY in the desktop app (window.sutraDesktop.openPath, desktop/src/preload.js); in a plain browser nothing is drawn, not even a disabled button.
 *  A click asks the server where the file is (`GET /api/teams/<dept>/file-path`), hands that full path to the app, which checks it once more and opens
 *  it, and says in a sentence why when it does not (a program is never opened from here). The label names no program: no system API says which program
 *  would open a file of a given type before it is opened. Renders as direct children of the bar (a button, and the sentence on a line of its own). */
export function OpenInApp({ dept, file, run }: { dept: string; file: string; run?: string }): ReactElement | null {
  const open = desktopOpener()
  const [said, setSaid] = useState<Said>({ status: 'idle' })
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  // another file, another version or another run is another question: the last answer is not about it
  useEffect(() => setSaid({ status: 'idle' }), [dept, file, run])
  if (open === null) return null

  const click = async (): Promise<void> => {
    setSaid({ status: 'busy' })
    let next: Said
    try {
      const answer = await open(await fetchFilePath(dept, file, run))
      next = answer.ok ? { status: 'opened' } : { status: 'failed', message: answer.error }
    } catch (err) {
      next = { status: 'failed', message: err instanceof Error && err.message ? err.message : OPEN_FAILED }
    }
    if (alive.current) setSaid(next)
  }
  return (
    <>
      <button type="button" className="btn ghost" disabled={said.status === 'busy'} onClick={() => void click()}>
        {said.status === 'busy' ? 'Opening…' : OPEN_LABEL}
      </button>
      {said.status === 'failed' && (
        <p className="doc-open-err" role="alert">
          {said.message}
        </p>
      )}
      <span className="sr-only" role="status">
        {said.status === 'opened' ? 'Opened in your default app' : ''}
      </span>
    </>
  )
}
