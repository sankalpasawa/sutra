import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/client'
import { AUTO_VALUE, fetchOutputSettings, optionsFor, pinOutput } from '../../api/output'
import type { OutputTypeRow } from '../../api/output'
import { fetchDecideDefault, saveDecideDefault } from '../../api/startDecide'

const FAILED = 'That was not kept. Try again.'
const STARTED = 'This project has made something already. Say in your request what it should make now.'

export interface RunOptions {
  /** What the next run makes, and the types the engine knows. */
  output: string
  outputs: ReadonlyArray<{ value: string; label: string }>
  setOutput: (value: string) => void
  /** null until the engine has answered: the switch is not drawn before, so it never shows a guess. */
  decide: boolean | null
  setDecide: (on: boolean) => void
  /** A choice is on its way to the project: the request waits for it, so it can never overtake it. */
  busy: boolean
  note: string
  /** The choices made while there is no project yet: they go to the one that is made. null means none was made. */
  held: { output: string | null; decide: boolean | null }
}

/** The options of the next request. With a project (`dept`) a choice is kept in that project at once (POST /api/output, POST /api/settings); without
 *  one it is held here, and kept in the project that is picked or made. */
export function useRunOptions(dept: string): RunOptions {
  const [types, setTypes] = useState<OutputTypeRow[]>([])
  const [output, showOutput] = useState(AUTO_VALUE)
  const [decide, showDecide] = useState<boolean | null>(null)
  const [held, setHeld] = useState<RunOptions['held']>({ output: null, decide: null })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const scope = useRef(dept)
  scope.current = dept

  async function keepOutput(team: string, value: string, before: string): Promise<void> {
    showOutput(value)
    setBusy(true)
    setNote('')
    try {
      const kept = await pinOutput(team, value)
      if (scope.current === team) showOutput(kept)
    } catch (err) {
      if (scope.current !== team) return
      const started = err instanceof ApiError && err.status === 409
      setNote(started ? STARTED : FAILED)
      const real = started ? await fetchOutputSettings(team).then((s) => s.output, () => before) : before
      if (scope.current === team) showOutput(real)
    } finally {
      setBusy(false)
    }
  }
  async function keepDecide(team: string, on: boolean): Promise<void> {
    showDecide(on)
    setBusy(true)
    setNote('')
    try {
      const kept = await saveDecideDefault(team, on)
      if (scope.current === team) showDecide(kept)
    } catch {
      if (scope.current !== team) return
      showDecide(!on)
      setNote(FAILED)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    let alive = true
    setNote('')
    fetchOutputSettings(dept).then(
      (s) => {
        if (!alive) return
        setTypes(s.types)
        if (dept && held.output !== null && held.output !== s.output) void keepOutput(dept, held.output, s.output)
        else showOutput(dept ? s.output : (held.output ?? s.output))
      },
      () => undefined, // the types could not be read: "Let the team decide" is still true
    )
    fetchDecideDefault(dept).then(
      (on) => {
        if (!alive) return
        if (dept && held.decide !== null && held.decide !== on) void keepDecide(dept, held.decide)
        else showDecide(dept ? on : (held.decide ?? on))
      },
      () => alive && showDecide(null),
    )
    if (dept) setHeld({ output: null, decide: null })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a choice that was held is given to the project once, when it is picked
  }, [dept])

  return {
    output,
    outputs: optionsFor(output, types),
    setOutput: (value) => {
      if (dept) return void keepOutput(dept, value, output)
      showOutput(value)
      setHeld((h) => ({ ...h, output: value }))
    },
    decide,
    setDecide: (on) => {
      if (dept) return void keepDecide(dept, on)
      showDecide(on)
      setHeld((h) => ({ ...h, decide: on }))
    },
    busy,
    note,
    held,
  }
}
