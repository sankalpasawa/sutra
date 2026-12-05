import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'

/** The "How the team works" link and the short dialog it opens (the old page's team card). */
export function HowTeamWorks(): ReactElement {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal()
      else d.setAttribute('open', '')
    }
    if (!open && d.open) {
      if (typeof d.close === 'function') d.close()
      else d.removeAttribute('open')
    }
  }, [open])

  return (
    <>
      <button type="button" className="team-link" onClick={() => setOpen(true)}>
        How the team works
      </button>
      <dialog ref={ref} className="team-how" aria-labelledby="team-how-title" onClose={() => setOpen(false)}>
        <h2 id="team-how-title" className="bric">
          How the team works
        </h2>
        <p>You talk to Asha, your Client Lead. The others do the work and never message you directly.</p>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Got it
        </button>
      </dialog>
    </>
  )
}
