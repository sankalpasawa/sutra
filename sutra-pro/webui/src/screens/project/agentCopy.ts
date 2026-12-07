/* The product's own words for the five function agents (deck 00 / 01: name, one-line role, "about"). Static copy, the same for every
 * team: it says what the agent is FOR, never what it did (that is read from the run). Pure data. */
import { AGENT_COLOR } from '../../components/ui/Avatar'

export const FUNCTION_ORDER = ['identity', 'adaptation', 'priority', 'coordination', 'audit'] as const
export type FunctionKey = (typeof FUNCTION_ORDER)[number]

export interface FunctionCopy {
  name: string
  role: string
  about: string
}

export const FUNCTION_COPY: Record<FunctionKey, FunctionCopy> = {
  identity: {
    name: 'Identity',
    role: 'Talks with you, keeps the brief',
    about: 'The only agent that talks to you. It turns your brief into a charter, asks when something is unclear, decides conflicts, and closes the run.',
  },
  adaptation: {
    name: 'Adaptation',
    role: 'Plans the work',
    about: 'Splits the charter into workflows, each with a goal, inputs and a done-test. When Audit sends work back, it proposes the fix.',
  },
  priority: {
    name: 'Priority',
    role: 'Prices it and sets the order',
    about: 'Puts a cost on every workflow and fix, keeps the run inside your budget, and decides what goes first.',
  },
  coordination: {
    name: 'Coordination',
    role: 'Runs the builders',
    about: 'Starts each funded workflow when its inputs are ready, gives it the files it may write, and holds work that waits on something.',
  },
  audit: {
    name: 'Audit',
    role: 'Checks every result',
    about: 'Reads each result in full, scores it against its done-test and the charter, runs the tests on a clean copy, and sends back what falls short.',
  },
}

export const isFunctionKey = (key: string): key is FunctionKey => (FUNCTION_ORDER as readonly string[]).includes(key)

/** The hue of an agent's letter badge: a function has its own, a builder (a workflow id) the coordination hue. */
export const colorOfAgent = (key: string): string => (isFunctionKey(key) ? AGENT_COLOR[key] : AGENT_COLOR.coordination)
