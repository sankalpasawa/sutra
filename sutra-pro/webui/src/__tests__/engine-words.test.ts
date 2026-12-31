// @vitest-environment node

// The webui has no @types/node, so the Node built-ins are loaded untyped (as sandbox-words.test.ts does).
/* eslint-disable @typescript-eslint/no-explicit-any */
const load = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readFileSync } = await load('node:fs')
const { fileURLToPath } = await load('node:url')
const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf8')

/** A file of the app: a pattern stands there without its backslashes. A file of the server: a text that goes on in the next line is one text. */
const page = (name: string): string => read(`webui/src/${name}`).replace(/\\/g, '')
const server = (name: string): string => read(`sutra_app/${name}`).replace(/"\s*\n\s*(?:#.*\n\s*)*[rf]*"/g, '')

/** What a page recognises by its words, because the record has no field for it: the file of the app, the file that writes the sentence, and the words that both hold.
 *  The tests of the pages have a copy of these sentences; written in other words by the server they would all stay green, and the page would lose the fact.
 *  A pair is a pattern of the page and the words that it finds. */
const WORDS: ReadonlyArray<readonly [app: string, from: string, words: ReadonlyArray<string | readonly [string, string]>]> = [
  ['screens/team/run/events.ts', 'engine/j2.py', ['Code ran ', ' check(s) for ', ' failed:', ' failed its checks on ', 'Stopped: ', 'Charter valid', 'Registered ', [' Workflow agents:', ' Workflow agents: ']]],
  ['lib/projectText.ts', 'engine/j2.py', ['budget reached']],
  ['lib/projectText.ts', 'engine/llm.py', ['signed out']],
  ['lib/projectText.ts', 'connectors/errors.py', ['not signed in']],
  ['screens/team/run/events.ts', 'engine/host/loop.py', ['stopped on request']],
  ['screens/team/run/promises.ts', 'engine/j2.py', ['Done with open items', 'done-when item ', ' is not built: ', "'s real run ", 'has not run', 'did not pass', ['blocked: ', ' blocked: ']]],
  ['screens/team/run/standing.ts', 'engine/j2.py', ['Done with open items', ['Stopped: budget reached', 'budget reached']]],
  ['screens/team/run/standing.ts', 'engine/host/loop.py', ['Stopped: stopped on request', 'Crashed']],
  ['screens/team/run/hands.ts', 'engine/rehydrate.py', [['Continuing (?:from )?run ', 'Continuing from run '], ['Continuing (?:from )?run ', 'Continuing run ']]],
  ['screens/team/files/QuestionsOpen.tsx', 'engine/j2_board.py', ['routed to']],
  ['lib/projectText.ts', 'orchestrator/tasks.py', [['(stopped|reset) by you', 'stopped by you'], ['(stopped|reset) by you', 'reset by you'], 'waiting task ', ' did not finish']],
  ['lib/projectText.ts', 'orchestrator/killswitch.py', ['kill switch']],
  ['lib/projectText.ts', 'orchestrator/projects.py', ['not approved: you said no', 'the computer did not allow it', ['decided_by owner', 'decided_by {row.decided_by}']]],
  ['lib/projectText.ts', 'orchestrator/conductor.py', ['a step it needed', 'no step finished', 'some steps', 'went quiet', ['the request', 'the request was cut off'],
    ...['its results', 'its verdict', 'it changed', 'it had', 'this step ', 'the project', 'the question', 'the review', 'the app was', 'the computer', 'your ', 'not approved', 'following'].map((begin) => [begin, `"${begin}`] as const)]],
  ['lib/projectText.ts', 'orchestrator/stopwords.py', [['you stopped it', 'You stopped it'], ['it was stopped', 'It was stopped before it finished'], ['it stopped', 'It stopped: '], ['the step before it did not finish', 'The step before it did not finish']]],
  ['screens/project/projectNest.ts', 'orchestrator/conductor.py', ['step it needed', 'waiting task']],
  ['screens/project/projectEvents.ts', 'orchestrator/projects.py', [['decided_by owner', 'decided_by {row.decided_by}']]],
  ['screens/project/projectStanding.ts', 'engine/j2.py', ['Done with open items']],
  ['screens/attention/entries.ts', 'orchestrator/nodes_store.py', ['the computer went to sleep before you answered', 'Sutra was closed before you answered', 'not approved: the question ran out of time']],
  ['api/attention.ts', 'orchestrator/conductor.py', ['the app was closed']],
  ['api/attention.ts', 'orchestrator/headsup.py', ['when the app closed']],
  ['screens/logs/healthWords.ts', 'ops/doctor.py', [' signed in', ' GB free', 'schema version ', 'writable', 'mode 600', ["'none'", '"none yet'], ["'valid'", '"valid '], ["'not installed'", '"not installed ']]],
  ['screens/logs/healthWords.ts', 'ops/app_checks.py', [' on, next at ']],
  ['screens/org/recordWords.ts', 'engine/j2_map.py', ['last seen:', 'no message recorded']],
  ['components/ask/splitQuestion.ts', 'engine/j2.py', ['Please send these:']],
  ['screens/reports/words.ts', 'orchestrator/diagnostics.py', [' pieces of work done', 'Final review: ', 'every check passed', ' checks passed']],
  ['screens/reports/found.ts', 'engine/j2.py', ['Dollar limit', 'Out of budget', "can't be funded", 'The same failure came back twice', ['used (?:its )?d+ (?:cycles|turns)', ' cycles (J2_MAX_CYCLES)'], ['used (?:its )?d+ (?:cycles|turns)', ' turns (the '], 'Findings (code tally):']],
  ['api/attention.ts', 'engine/j2.py', ['Raise budget by ', '[adds ']],
  ['api/teamDocs.ts', 'engine/j2.py', ['in the sandbox', 'on a copy']],
  ['api/atomLog.ts', 'engine/fnodes/checks.py', ['deferred:']],
  ['api/agentStory.ts', 'engine/j2_agent.py', ['below', 'not scored']],
  ['api/vault.ts', 'engine/j2.py', ['J2 run report']],
  ['api/vault.ts', 'engine/j2_artifacts.py', ['Realization plan']],
  ['api/org.ts', 'orchestrator/reorg_preview.py', ['a yes would be refused', '“Call it”']],
  ['api/work.ts', 'orchestrator/work.py', [['was closed', 'Sutra was closed'], ['answered', 'Sutra answered'], ['could not check', 'Sutra could not check']]],
]

describe('the words that a page recognises are the ones that the server writes', () => {
  // mutation: "is not built: " in engine/j2.py written as "was not built: ", or the pattern of promises.ts (red: the open points of a finished run are gone)
  it.each(WORDS)('%s and %s', (app, from, words) => {
    const here = page(app), there = server(from)
    for (const [mine, theirs] of words.map((w) => (typeof w === 'string' ? [w, w] : w))) {
      expect(here.includes(mine!), `"${mine}" stands in ${app} no more: take it out of this list`).toBe(true)
      expect(there.includes(theirs!), `${from} does not write "${theirs}" any more, and ${app} looks for it`).toBe(true)
    }
  })
})
