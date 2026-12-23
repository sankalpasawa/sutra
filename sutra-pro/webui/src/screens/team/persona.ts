/** The five people of a team and the plain words the page speaks in (ports j2_ui.html PEOPLE :1036-1041 and plain() :975-1009).
 *  Asha (Client Lead: Identity), the Makers Mira (Writer), Kabir (Designer) and Dev (Developer), and Nora (Quality check: Audit).
 *  The names, roles and one-line "does" are fixed words, never read from the server. */
import type { PersonKey } from '../../api/teamRun'

export interface Persona {
  key: PersonKey
  name: string
  role: string
  does: string
  /** The word that follows the name on a part card: "Mira is writing this". */
  verb: string
}

export const PERSONAS: Record<PersonKey, Persona> = {
  asha: { key: 'asha', name: 'Asha', role: 'Client Lead', does: 'Talks to you, writes down what you want and keeps the team on track', verb: 'planning' },
  mira: { key: 'mira', name: 'Mira', role: 'Writer', does: 'Writes the words: sections, documents, answers', verb: 'writing' },
  kabir: { key: 'kabir', name: 'Kabir', role: 'Designer', does: 'Designs the look, the layout and the big picture', verb: 'designing' },
  dev: { key: 'dev', name: 'Dev', role: 'Developer', does: 'Builds the parts that do things: forms, buttons, the details', verb: 'building' },
  nora: { key: 'nora', name: 'Nora', role: 'Quality check', does: 'Checks every part, and the whole, against your list', verb: 'checking' },
}

/** The order the rail shows them in. */
export const CREW: readonly PersonKey[] = ['asha', 'mira', 'kabir', 'dev', 'nora']

/** The function that is a person: Identity is Asha, Audit is Nora (raw_chat.js PEOPLE). The other functions stay backstage. */
export const FUNCTION_PERSON: Record<string, PersonKey> = { identity: 'asha', audit: 'nora' }

/** The three agents that work backstage: no face, a plain name and what they do (the Agent Org card's words). */
export const BACKSTAGE: Record<string, { name: string; does: string }> = {
  adaptation: { name: 'Planner', does: 'Plans the work' },
  priority: { name: 'Budget lead', does: 'Picks what comes first' },
  coordination: { name: 'Scheduler', does: 'Hands out the work' },
}

/* ---- plain(): internals become plain words; nothing is invented. Order matters: specific phrases first, then names and words. ---- */
const AGENT = '(?:Identity|Adaptation|Priority|Coordination|Validator|W-\\d+(?: Builder)?|Builder)'
const END = String.raw`[^\n]*?(?=\s\([a-z ,]+\)$|$)`
const TECH: Array<[RegExp, string]> = [
  [new RegExp(String.raw`\b(?:\d+ )?(?:JS|JavaScript) errors?(?:\(s\))?(?: on load)?: ` + END, 'gim'), 'the page shows a script error'],
  [new RegExp(String.raw`\bform (\d+) throws on submit: ` + END, 'gim'), 'form $1 breaks when someone sends it'],
  [new RegExp(String.raw`\bUncaught \w*Error\b:? ` + END, 'gm'), 'a script error'],
  [/\bform (\d+) never submits although every field is valid\b/gi, "form $1 doesn't send even when it's filled in right"],
  [/\bform (\d+) has no submit (?:button|control)\b/gi, 'form $1 has no send button'],
  [/\bphone overflow \d+px\b/gi, 'the page scrolls sideways on a phone'],
  [/\bdesktop overflow \d+px\b/gi, 'the page scrolls sideways on a computer'],
  [/\bbroken (?:in-page )?link #[\w-]+/gi, 'a link on the page leads nowhere'],
  [/\bno horizontal overflow at 360px and 1280px\b/gi, 'no sideways scrolling on phones or computers'],
  [/\bhorizontal overflow\b/gi, 'sideways scrolling'],
  [/\b(?:JS|JavaScript) errors\b/g, 'script errors'],
  [/\b(?:a )?JS error\b/g, 'a script error'],
  [/\bsubmit control\b/gi, 'send button'],
  [/\s*\(action or mailto\)/gi, ''],
  [/\bNEEDS_REVISION\b/g, 'needs work'],
]
const PLAIN: Array<[RegExp, string]> = [
  ...TECH,
  [/(?<![\w.])@[\w-]+[,:]?/g, ''],
  [/\(?\bJ2(?:\.[a-h]|_[A-Z_]+(?:=\S*)?)?\)?/g, ''],
  [/\bClause:\s*/g, ''],
  [/\s+(?:on|in|for|of) [CFW]-\d+\b/g, ''],
  [/\bF-(\d+)\b/g, 'item $1'],
  [/\bC-\d+\b/g, ''],
  [/\b[Tt]he Requester\b/g, 'you'],
  [/\bRequester's\b/g, 'your'],
  [/\bRequester\b/g, 'you'],
  [/\bCOUNTER\b/g, 'a smaller offer'],
  [/\bGRANT\b/g, 'a yes'],
  [/\bREFUSE\b/g, 'a no'],
  [/\bover (?:the )?budget\b/gi, 'more than planned'],
  [/\bout of budget\b/gi, 'out of planned effort'],
  [/(?<!Raise )\bbudgets?\b(?! reached)/gi, 'effort'],
  [/\bunits\b/g, 'work credits'],
  [/\bunit\b/g, 'work credit'],
  [/\bdone[-_ ]when list\b/gi, 'checklist'],
  [/\bdone[-_ ]when (items?)\b/gi, 'checklist $1'],
  [/\bdone[-_ ]when\b/gi, 'checklist'],
  [/\bthe render check is clean\b/gi, 'it works on phones and computers'],
  [/\brender check\b/gi, 'browser check'],
  [/\bworkable\b/gi, 'ready to use'],
  [/\bcharter\b/gi, 'plan'],
  [/\bworkflows\b/gi, 'tasks'],
  [/\bworkflow\b/gi, 'task'],
  [/\bcycles\b/gi, 'rounds'],
  [/\bcycle\b/gi, 'round'],
  [/\benvelope\b/gi, 'limit'],
  [/\brate[- ]card\b/gi, 'price list'],
  [/\bAI calls?\b/gi, 'steps'],
  [/\bmock\b/gi, 'sample'],
  [/\bAudit's\b/g, "our checks'"],
  [/\bAudit\b/g, 'our checks'],
  [new RegExp(`\\b${AGENT}'s\\b`, 'g'), "the team's"],
  [new RegExp(`\\b${AGENT}\\b`, 'g'), 'the team'],
]

/** Internal words to plain ones, spacing tidied, each sentence capitalised. */
export function plain(text: unknown): string {
  const t = PLAIN.reduce((a, [re, to]) => a.replace(re, to), typeof text === 'string' ? text : text == null ? '' : String(text))
  return t
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\(\s*\)/g, '')
    .trim()
    .replace(/(^|[.!?]\s+|\n)([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase())
}
