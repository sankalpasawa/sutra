import type { LibraryCounts, LibraryTemplate, SkillStatus, SkillTrial } from '../../api/libraryItems'
import type { ShapeFit, TemplateField, TemplateUse } from '../../api/templateDetail'
import type { SkillVersion } from '../../api/skillDetail'
import type { State } from '../../components/ui/Mark'
import { extOf, fileKind } from '../../lib/files'
import { capital, several } from '../../lib/words'

/** A skill's name as a person writes it: the Library keeps "read-a-price-list". */
export const skillTitle = (name: string): string => {
  const words = /\s/.test(name) ? name : name.replace(/-/g, ' ')
  return capital(words)
}

/** A workflow's number as the Map writes it: "W-3.2" is "W3.2". */
export const tagOf = (id: string | null): string | undefined => id?.replace(/^W-/, 'W')

/** Where a skill stands: its mark, its word, and what that means. */
export const STANDING: Record<SkillStatus, { mark: State; word: string; says: string }> = {
  proven: { mark: 'done', word: 'proven', says: 'Proven: a build with it did better than one without.' },
  provisional: { mark: 'live', word: 'on trial', says: 'On trial: it stays only if builds with it do better than builds without.' },
  dropped: { mark: 'off', word: 'dropped', says: 'Dropped: no builder gets it any more.' },
}

/** How a skill stands, in a few sentences: what its builds came to, and what comes next. */
export function standingWords(t: SkillTrial): string {
  const none = 'No build has used it yet.'
  const built = t.used === 0 ? none : `${several(t.used, 'build')} used it, ${t.passed === t.used ? (t.used === 1 ? 'and it passed' : 'and all passed') : `${t.passed} passed`}.`
  const next = t.status === 'dropped' ? (t.why ? `It was dropped: ${t.why.replace(/\.$/, '')}.` : '') : t.status === 'provisional' ? (t.ready ? 'It can be tested now.' : (t.waiting ?? '')) : ''
  return [STANDING[t.status].says, built, next].filter(Boolean).join(' ')
}

/** Where a version of a skill came from. */
export function sourceWords(from: SkillVersion['from'], t: SkillTrial | null): string {
  if (from === 'internet') return t?.fromSource ? `Taken from ${t.fromSource}, a source you listed` : 'Taken from a source you listed'
  if (from === 'rewrite') return 'Corrected from a builder’s notes'
  if (from === 'written') return 'The Planner wrote it'
  return 'Where it came from is not recorded'
}
/** What the Planner wrote it for, in its own words, as a sentence beside the one above. */
export const needWords = (from: SkillVersion['from'], t: SkillTrial | null): string => (from === 'written' && t?.need ? `It was needed for this: ${t.need}${/[.!?…]$/.test(t.need) ? '' : '.'}` : '')
export const SOURCE: Record<NonNullable<SkillTrial['from']>, string> = { written: 'the Planner', internet: 'a listed source', rewrite: 'a builder’s notes' }

/** The templates that come with Sutra, in words for you: their record holds a machine's name ("DESIGN generic template") and no sentence. */
const OWN: Record<string, { title: string; about: string }> = {
  'design generic template': { title: 'Look of a brand', about: 'Colours, letters and spaces in one place' },
  'goal generic template': { title: 'Goal', about: 'What the work is for, the facts it rests on, and what was assumed' },
  'website generic template': { title: 'Part of a page', about: 'What one part of a website says and looks like, and the facts behind it' },
}
export const templateTitle = (name: string): string => OWN[name.toLowerCase()]?.title ?? name
export const templateAbout = (name: string): string => OWN[name.toLowerCase()]?.about ?? ''

/** How often a template was used, counted as the Library's card counts: the run that made it is left out. */
export const usedBy = (t: LibraryTemplate): number => Math.max(t.checked, t.usedRuns)

/** The templates of this computer that the Library does not list, and why; '' when it lists them all. */
export function hiddenWords({ ofTests, noMaker }: LibraryCounts): string {
  const why = [ofTests > 0 && `${several(ofTests, 'template')} made by test runs`, noMaker > 0 && `${several(noMaker, 'template')} with no maker on record`].filter(Boolean)
  return why.length > 0 ? `Not listed: ${why.join(' and ')}.` : ''
}

const TYPES: Record<string, string> = { string: 'text', array: 'list', object: 'group', integer: 'number', boolean: 'yes or no' }
/** What a field holds, in plain words: "text", "list, may be left out", "one of low, high". */
export function fieldWords(f: TemplateField): string {
  const type = f.allowed?.length ? `one of ${f.allowed.join(', ')}` : (TYPES[f.type] ?? f.type)
  return f.required ? type : `${type}, may be left out`
}

export const useMark: Record<TemplateUse['checks'], { mark: State; label: string }> = {
  passed: { mark: 'done', label: 'passed its checks' },
  failed: { mark: 'bad', label: 'failed its checks' },
  'not finished': { mark: 'wait', label: 'not finished' },
  'not recorded': { mark: 'off', label: 'not recorded' },
}

/** Why each field of the template fits: the workflow makes it, you asked for it, the Planner named the fact, or the facts say the word. */
const fitWords = (fits: ShapeFit[]): string =>
  fits.map((f) => (f.by === 'declared output' ? `${f.field} (the workflow makes ${f.output})` : f.by === 'need field' ? `${f.field} (asked for)` : f.by === 'cited fact' ? `${f.field} (the Planner named “${f.fact}”)` : `${f.field} (the facts say ${f.words.join(', ')})`)).join(', ')

/** Why a sure match was not possible ("The need had 2 facts; a sure match needs 3 ..."), or null. */
export const tooFewWords = (f: { facts: number; least: number } | null): string | null => (f ? `The need had ${several(f.facts, 'fact')}; a sure match needs ${f.least.toLocaleString()}, so the template was chosen, not matched.` : null)

/** Why a workflow got this template: the reason that was written down, who chose, what was refused, and which fields fit. Only what is recorded. */
export function whyWords(u: TemplateUse): string[] {
  return [
    u.reason ?? 'No reason was written down.',
    u.chosenBy === 'code' ? 'The Library had no template for this part, so a new one was made.' : u.chosenBy === 'adaptation' ? 'The Planner chose it.' : '',
    tooFewWords(u.tooFewFacts) ?? '',
    ...u.pickRejected.map((x) => (x.template ? `${x.template} was refused: ${x.why}.` : `Another one was refused: ${x.why}.`)),
    u.shapeFit.length > 0 ? `Fits: ${fitWords(u.shapeFit)}.` : '',
  ].filter(Boolean)
}

/** What a file of a result is for, from the kind of file it is. */
export function fileRole(path: string): string {
  const kind = fileKind(path)
  if (kind === 'json') return 'for other agents'
  if (kind === 'frame') return 'a page'
  if (kind === 'image') return 'a picture'
  if (kind === 'table') return 'a table'
  if (kind === 'markdown' || kind === 'text') return 'a text'
  if (kind === 'code') return 'code'
  return extOf(path) === 'pdf' ? 'to print' : ''
}
