import { useCallback, useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import { errorWords } from '../../api/client'
import { tooLong } from '../../api/newProject'
import type { Access } from '../../api/newProject'
import { useHere } from '../../hooks/useHere'
import { useNewProject } from '../../hooks/useNewProject'
import type { MadeProject } from '../../hooks/useNewProject'
import { teamRoute } from '../../lib/routes'
import { emptyBox } from '../../lib/keptRequest'
import { nameFromRequest } from '../new/words'
import { sendRequest } from '../../lib/sendRequest'
import { useGate } from '../../hooks/useGate'

/** The box that keeps what was filled in for a start of this recipe (lib/keptRequest). */
export const answersOf = (recipe: string): string => `recipe-${recipe}`

export interface StartOrder {
  /** The recipe's id: its answers are kept until they are out. */
  recipe: string
  /** The recipe's name: a new project gets it. */
  title: string
  text: string
  files: File[]
  /** The project that does it; null for a new one. */
  project: { id: string; name: string } | null
  /** The names a new project cannot have. */
  taken: string[]
  /** The folder of yours that a new project works in, and what it may do there; '' for a new folder of its own. */
  folder: string
  access: Access | null
  /** The dollars of this start; null for the usual budget. */
  usd: number | null
}

/** Sends what a recipe became as the first request of a new project, or as the next one of a project that exists, and opens that project. It is the
 *  way every request goes (Start): what must be there first is asked for in the window that `gate` draws, and a file that did not arrive holds a new
 *  project back: `held` is then that project. It is busy from the first press on, so a second one sends nothing. */
export function useRecipeStart(): { busy: boolean; error: string; gate: ReactElement | null; held: { made: MadeProject; busy: boolean } | null; send: (order: StartOrder) => Promise<void>; retry: (name: string) => void; start: () => void } {
  const navigate = useNavigate()
  const { state, create, retry, start, dismissError } = useNewProject()
  const here = useHere()
  const { pass, gate } = useGate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (state.phase === 'editing' && state.error) {
      setError(state.error.message)
      setBusy(false)
    } else if (state.phase === 'done' && state.made.start === 'sent') navigate(teamRoute(state.made.id))
  }, [state, navigate])

  const send = useCallback(
    async (order: StartOrder): Promise<void> => {
      const long = tooLong(order.text)
      if (long) return setError(long)
      setBusy(true)
      setError('')
      dismissError()
      if (!(await pass())) return setBusy(false)
      if (!order.project) {
        const made = await create({ name: nameFromRequest(order.title, order.taken), folder: order.folder, access: order.access, brief: order.text, usd: order.usd, files: order.files })
        if (made.phase === 'done') emptyBox(answersOf(order.recipe)) // the project is there, and has the request in its own box until it is sent
        return
      }
      try {
        await sendRequest(order.project, order.text, order.files, order.usd)
        emptyBox(answersOf(order.recipe))
        if (here.current) navigate(teamRoute(order.project.id))
      } catch (err) {
        setError(errorWords(err))
        setBusy(false)
      }
    },
    [pass, create, dismissError, navigate, here],
  )
  return { busy, error, gate, held: state.phase === 'done' && state.made.start !== 'sent' ? { made: state.made, busy: state.busy } : null, send, retry, start }
}
