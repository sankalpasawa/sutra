/** The engine begins a message with whom it is for ("@Requester", "@Adaptation", "@W-3 Builder") and names its people that way inside a text too. The
 *  owner reads the same words with the names that the app gives the team. */
import { JOB, isJob } from './faces'

const NAMES = 'Identity|Adaptation|Priority|Coordination|Audit'
/** A workflow, or a part of one that was cut into several: "W-3", "W-3.2.1". */
export const FLOW = 'W-\\d+(?:\\.\\d+)*'
const FIRST = new RegExp(`^\\s*@(Requester|${NAMES}|${FLOW})\\b(?:\\s+Builder\\b)?[\\s:,]*`, 'i')
const INSIDE = new RegExp(`(^|[^\\w@/.])@(?:(${NAMES})\\b|(${FLOW})\\b(?:\\s+Builder\\b)?)`, 'g')
/** A workflow by its number alone. In a path or in the name of a file ("out/W-3.md") the number stays as it is. */
const NUMBER = new RegExp(`(^|[^\\w@/\\\\.-])(${FLOW})(?![\\w/\\\\-]|\\.\\w)`, 'g')

/** The name of each workflow of the run, by its id. */
export type FlowNames = Readonly<Record<string, string>>

/** Whom a message is for, and its words without that: 'you', a function's key, a workflow's id, or '' when it names nobody. One that is for you and for
 *  somebody of the team is for the team, and you read along. */
export function addressed(text: string): { to: string; text: string } {
  let rest = text
  let to = ''
  for (let m = FIRST.exec(rest); m; m = FIRST.exec(rest)) {
    const name = m[1]!.toLowerCase()
    rest = rest.slice(m[0].length)
    if (name !== 'requester') to = isJob(name) ? name : name.toUpperCase()
    else if (!to) to = 'you'
  }
  return { to, text: rest }
}

/** Who that is, as the app says it: "the Planner", "W3 Read the mail"; '' for you and for nobody. */
export function receiver(to: string, flows: FlowNames = {}): string {
  if (isJob(to)) return `the ${JOB[to]}`
  return /^W-/.test(to) ? [to.replace('-', ''), flows[to]].filter(Boolean).join(' ') : ''
}

/** The team writes about you as "the Requester". */
const YOU: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b[Tt]he Requester(?:'|’)s\b/g, 'your'],
  [/\b[Tt]he Requester is\b/g, 'you are'],
  [/\b[Tt]he Requester was\b/g, 'you were'],
  [/\b[Tt]he Requester has\b/g, 'you have'],
  [/\b(?:[Tt]he )?Requester\b/g, 'you'],
]
const aboutYou = (text: string): string => YOU.reduce((t, [was, now]) => t.replace(was, now), text).replace(/(^|[.!?]\s+)you/g, (_, before: string) => `${before}You`)

/** A message as the owner reads it. */
export function plainMessage(text: string, flows?: FlowNames): string {
  const { to, text: words } = addressed(text)
  const said = (/\bRequester\b/.test(words) ? aboutYou(words) : words)
    .replace(INSIDE, (_, before: string, job: string | undefined, flow: string | undefined) => before + receiver(job ? job.toLowerCase() : flow!, flows))
    .replace(NUMBER, (_, before: string, flow: string) => before + flow.replace('-', ''))
  const who = receiver(to, flows)
  return who ? `To ${who}: ${said}` : said
}
