import type { TeamState } from '../../../api/teamRun'
import type { State } from '../../../components/ui/Mark'
import { tagOf } from '../map/nest'

export interface Promised {
  text: string
  /** done: it is met; ask: it is not; off: nobody has judged it. */
  state: State
  /** What the Reviewer saw, or why it was not built. */
  note: string
}

/** What a finished run names as still open, one line for each: a thing you asked for by its number, a workflow by its name, or its run with real data. */
const LINES = /(?:; |[.:] )(?=done-when item \d+|[^;:.]+ is not built: |W-[\w.-]+'s real run )/
const linesOf = (outcome: string): string[] => (/^Done with open items/.test(outcome) ? outcome.split(LINES).slice(1).map((l) => l.replace(/\.\s*$/, '')) : [])
const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

type Judged = Pick<TeamState, 'wanted' | 'verdicts' | 'outcome'>

/** Everything that you asked for and how it came out: by the newest judgement of the Reviewer, and not met when the run ended with it still open. */
export function promisesOf(s: Judged): Promised[] {
  const all = s.verdicts.length ? s.verdicts.map((v): Promised => ({ text: v.text, state: v.met ? 'done' : 'ask', note: v.note })) : s.wanted.map((text): Promised => ({ text, state: 'off', note: '' }))
  for (const line of linesOf(s.outcome)) {
    const wanted = s.wanted[Number(/^done-when item (\d+)/.exec(line)?.[1]) - 1], it = all.find((p) => p.text === wanted)
    if (!it || it.state === 'ask') continue
    it.state = 'ask'
    it.note = upper(/ (?:blocked: |\((?:not built|blocked): )(.*?)\)?$/.exec(line)?.[1] ?? '')
  }
  return all
}

/** What is still open: the things you asked for that are not met, and what the run names beside them. */
export function openOf(s: Judged): Promised[] {
  const beside = linesOf(s.outcome).flatMap((line): Promised[] => {
    const [, name, why = ''] = /^(?!done-when)([^;:.]+) is not built: (.*)$/.exec(line) ?? []
    if (name) return [{ text: `${upper(name)} is not built.`, state: 'ask', note: upper(why) }]
    const [, id, how, more = ''] = /^(W-[\w.-]+)'s real run (has not run|did not pass)(?:: (.*))?$/.exec(line) ?? []
    return id ? [{ text: `The run of ${tagOf(id)} with real data ${how === 'has not run' ? 'has not happened' : 'did not pass'}.`, state: 'ask', note: upper(more) }] : []
  })
  return [...promisesOf(s).filter((p) => p.state === 'ask'), ...beside]
}
