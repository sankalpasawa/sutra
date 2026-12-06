/** What each of the five people is doing, in one line (ports j2_ui.html liveLines :1103, liveSaid :1096, sCrew :1105, STEP_PERSON :1095).
 *
 *  The line of a person, first match wins:
 *    1. what they are doing now, from `state.live` (an agent working this moment), only while the run is running
 *    2. their own last line of the team stream ("Mira finished hero copy")
 *    3. the run's step in plain words (STEP_WORDS), only on the person whose step it is and only while running; the first step
       (reading the request) has no words, so it stays "Waiting for their turn" as on the owner's screen
 *    4. "Waiting for their turn", while the run is running or waiting
 *  then the open question overrides Asha ("Has a question for you" / "Needs your OK") and a part that waits on an answer overrides
 *  its maker ("Parked on your answer"). Pure; the backstage roles (Planner, Budget lead, ...) never get a line. */
import type { ChatRow, PersonKey, TeamState } from '../../api/teamRun'
import { CREW, FUNCTION_PERSON, PERSONAS, plain } from './persona'
import { isApproval, isAsking, talk } from './phase'
import type { TeamAsks } from './phase'

/** Whose step it is: planning, pricing, rulings and the workable check are the Client Lead's, Audit is Nora's. Building (6) shows each
 *  builder's own live line instead. */
export const STEP_PERSON: Record<number, PersonKey> = { 1: 'asha', 2: 'asha', 3: 'asha', 4: 'asha', 5: 'asha', 7: 'nora', 8: 'asha' }

export const WAITING = 'Waiting for their turn'

/** The step the run is on, in plain words (the engine's own step names are internal). Step 6, building, has no line of its own: each
 *  builder's live line says what they do. */
export const STEP_WORDS: Record<number, string> = {
  2: 'Planning the work',
  3: 'Pricing the plan',
  4: 'Settling the plan',
  5: 'Opening the parts',
  7: 'Checking the result',
  8: 'Checking it is ready to use',
}
const WHAT_CHARS = 120

export interface CrewLine {
  key: PersonKey
  line: string
  /** Working right now (a live agent is theirs). */
  busy: boolean
  /** Has a question for the owner, or a part parked on one. */
  ask: boolean
  /** The part is parked on the owner's answer. */
  parked: boolean
}

/** The live agents of a running run, each with the person it is (a builder: the person of the part it builds; Identity and Audit are
 *  Asha and Nora) and what it is doing. */
export function liveWork(s: TeamState): Array<{ key: string; person: PersonKey | ''; what: string }> {
  if (s.status !== 'running') return []
  return s.live.map((e) => {
    const part = s.parts.find((p) => p.workflows.includes(e.key))
    return {
      key: e.key,
      person: part ? part.person : (FUNCTION_PERSON[e.key] ?? ''),
      what: plain(e.tool || part?.name || STEP_WORDS[e.step || s.step] || '').slice(0, WHAT_CHARS),
    }
  })
}

export function crew(s: TeamState, chat: ChatRow[], asks: TeamAsks = []): Record<PersonKey, CrewLine> {
  const lines = talk(s)
  const live = liveWork(s)
  const running = s.status === 'running'
  const out = {} as Record<PersonKey, CrewLine>
  for (const k of CREW) {
    const mine = live.find((l) => l.person === k && l.what)
    const said = [...lines].reverse().find((x) => x.who === k)
    const step = running && STEP_PERSON[s.step] === k ? (STEP_WORDS[s.step] ?? '') : ''
    out[k] = {
      key: k,
      line: mine ? mine.what : said ? `${PERSONAS[k].name} ${said.text}` : step || (running || s.status === 'waiting' ? WAITING : ''),
      busy: !!mine,
      ask: false,
      parked: false,
    }
  }
  if (isAsking(s, chat, asks)) {
    out.asha = { ...out.asha, line: isApproval(s, asks) ? 'Needs your OK' : 'Has a question for you', busy: false, ask: true }
  }
  const parked = s.parts.find((p) => p.st === 'ask')
  if (parked) out[parked.person] = { ...out[parked.person], line: 'Parked on your answer', busy: false, ask: true, parked: true }
  return out
}
