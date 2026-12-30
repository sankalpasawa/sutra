import { plainMessage } from '../../lib/addressed'

/** The words of the record of an agent. The engine writes the same sentences for every team (sutra_app/library/specs/function_specs.json): here each has the words of the app. */
const SAID: Readonly<Record<string, string>> = {
  // what each of the five is for
  'charter guardian and conflict closer': 'Keeps what you asked for, and decides when two of the team disagree.',
  'sense the goal gap and propose how to close it': 'Sees what is still missing, and plans the workflows that make it.',
  'resource bargain and envelope authority': 'Decides what each workflow may cost.',
  'ordering, dependencies, handoffs and collision prevention': 'Decides what runs when, so that nobody gets in the way of another.',
  'independent evidence-based check': 'Checks the work on its own, by what is really there.',
  // what they read
  charter: 'The Charter',
  proposals: 'What the Planner proposes',
  findings: 'What the Reviewer found',
  alarms: 'Warnings',
  'recorded rules': 'The rules of the team',
  record: 'What was done so far',
  results: 'The results',
  constraints: 'What the work has to keep to',
  'capability catalogue': 'What the team is able to do',
  'available resources': 'The budget that is left',
  'current envelopes': 'What each workflow may cost',
  'reported spend': 'What was spent',
  'registered workflows': 'The workflows of the plan',
  envelopes: 'What each workflow may cost',
  triggers: 'When a workflow is to begin',
  dependencies: 'Which workflow waits for which',
  locks: 'Which files are in use',
  schedule: 'The order of the work',
  'registered workflow': 'The workflow it checks',
  'run record': 'The record of the run',
  'result artifact': 'The result',
  sources: 'The sources',
  // what they must never do
  'invent a new goal or rule': 'Make up a new goal or rule',
  'choose tools or implementation steps': 'Choose the tools or the steps of the work',
  'increase an envelope': 'Raise a budget',
  'choose which workflow runs first': 'Choose which workflow runs first',
  'rewrite a proposal to make it acceptable': 'Rewrite a plan so that it can be accepted',
  'ask the Requester merely because agents disagree': 'Ask you only because two of the team disagree',
  'design, allocate, schedule, execute or audit': 'Plan, price, order, do or check the work itself',
  'see budget, rate card, workflow costs, estimates or envelopes': 'Look at budgets, prices or estimates',
  'mix what is for the Requester with what is for the agents in one reply': 'Mix what is for you with what is for the team',
  'grant your own resources': 'Give itself a budget',
  'claim a workflow passed validation': 'Say that a workflow passed its check',
  'schedule a run': 'Decide when a run begins',
  'declare your result correct': 'Call its own result correct',
  'ask the Requester directly': 'Ask you directly',
  'hide a capability or permission dependency': 'Hide that the work needs a tool or a permission',
  'expand scope to make a proposal appear more valuable': 'Make the work larger so that it looks more useful',
  'say which accepted workflow runs first': 'Say which workflow runs first',
  'reject a proposal because you dislike its method when it fits the envelope': 'Refuse a plan that fits the budget because it dislikes the way',
  'grant undeclared or unlimited resources': 'Give out money that nobody asked for, or without a limit',
  'change the department goal': 'Change the goal of the team',
  'convert a resource decision into a policy decision': 'Turn a question of money into a rule',
  'choose strategy, design workflows or judge content quality': 'Choose the way, plan workflows or judge how good the work is',
  'decide that an expensive workflow is not worthwhile': 'Decide that a workflow is not worth its price',
  'resolve a policy conflict': 'Settle a disagreement about the rules',
  'modify the workflow steps': 'Change the steps of a workflow',
  'mark a result correct': 'Call a result correct',
  'allocate budgets, decide the goal or judge result quality': 'Share out budgets, decide the goal or judge the result',
  'design the workflow': 'Plan the workflow',
  'repair the result': 'Repair the result',
  'assign resources': 'Give out money or time',
  'schedule rework': 'Decide when work is done again',
  'decide policy': 'Decide the rules',
  'pre-approve a proposed workflow because its output could be audited': 'Approve a plan beforehand because its result can be checked',
  'invent evidence': 'Make up evidence',
  'report a score without naming the failed criterion': 'Give a score without naming the point that failed',
  // what a piece of work was for
  'The brief becomes a charter that passes the stamp, or the owner is asked what is missing': 'Your request becomes the Charter, or you are asked what is missing',
  'The goal is declared reached only if code finds the site workable': 'The goal counts as reached only when the result works',
  "The owner's answer is read and passed on": 'Your answer is read and passed on',
  "The owner's answer to the first question is recorded": 'Your first answer is kept',
  'Workflows are proposed whose work atoms follow the atom rules': 'Workflows are proposed for what is still missing',
  'The proposal is priced GRANT, COUNTER or REFUSE with a limit, within the budget left': 'What is proposed gets a price and a limit, within the budget that is left',
  'The run envelope of the workflow is checked, it runs only within its limits': 'A workflow is held against its budget before it runs',
  'Registered workflows get an order and named holds': 'The workflows get an order, and what each one waits for',
  'Every done-when item has a finding with evidence': 'Every point of the Charter is checked, each with its reason',
}
const ANSWER = /^The \w+ answers the hand-off .+ with a reply that follows its rules$/
/** A sentence that still speaks of the engine's own parts says nothing here. */
const ENGINE = /\bJ2\b|\b(?:atoms?|envelopes?|hand-off)\b/i

/** A line of the record as a person reads it, '' when it has no plain words. */
export function plainLine(text: string): string {
  if (SAID[text]) return SAID[text]
  if (ANSWER.test(text)) return 'A question of the team is answered'
  const said = plainWords(text)
  return ENGINE.test(said) ? '' : said
}
/** Words that an agent wrote itself: whom they are for, the names of the five and the numbers of the workflows as everywhere in the app. */
export const plainWords = (text: string): string => plainMessage(text.replace(/\bJ2\.[a-h]:?\s*/g, '')).replace(/\bW-(?=\d)/g, 'W').replace(/@(?=you\b)/g, '').trim()

/** The engine keeps so many letters of the last message of an agent, and does not say that it went on. */
const KEPT = 140
/** What an agent said last, or does now; '' when it said nothing. */
export function lastWords(detail: string): string {
  const text = detail.replace(/^last seen:\s*/, '')
  if (text === 'no message recorded') return ''
  return plainWords(text.length < KEPT || text.endsWith('…') ? text : `${text.replace(/\s+\S*$/, '')}…`)
}

/** What a piece of work read. The engine sums it up under a label; a label whose text is a part of its own instructions is left out. */
export function readLine(line: string): string {
  const [, label, text] = /^(charter|ledger|workflows|findings|proposal|offer|lessons|workflow|conflict|dispute|chat|task): (.*)$/s.exec(line) ?? []
  if (!label) return plainLine(line)
  const n = (of: RegExp): string => of.exec(text!)?.[1] ?? '', count = (k: string, one: string): string => (k ? `${k} ${one}${k === '1' ? '' : 's'}` : '')
  if (label === 'charter') return ['The Charter', count(n(/(\d+) done-when items/), 'point')].filter(Boolean).join(', ')
  if (label === 'workflows') return count(n(/^(\d+) registered/), 'workflow')
  if (label === 'chat') return count(n(/^(\d+) messages/), 'message')
  if (label === 'ledger') {
    const [, used, all] = /^budget (\d+)\/(\d+) used/.exec(text!) ?? []
    // the engine counts in credits, whose price in dollars it measures anew in every run: only the share can be said
    return Number(all) > 0 ? `The budget, ${Math.round((Number(used) / Number(all)) * 100)}% used` : ''
  }
  if (label === 'findings') {
    const [, met, all] = /: (\d+)\/(\d+) pass/.exec(text!) ?? []
    return all ? `The last check: ${met} of ${all} points met` : 'What the Reviewer found'
  }
  return ''
}
