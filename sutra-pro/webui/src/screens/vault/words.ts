import type { NoteKind, NoteText } from '../../api/vault'
import { JOB, faceOf } from '../../lib/faces'
import { clock, day } from '../../lib/when'
import { tagOf } from '../library/words'

export const KIND_WORD: Record<NoteKind, string> = { artifact: 'Written in a run', file: 'Files of a run', template: 'Templates', skill: 'Skills', note: 'About you', transcript: 'Chats' }

export const isFlow = (by: string): boolean => /^w-?\d/i.test(by)
/** Who wrote a note: a job, the builder of a workflow (`flow` is its name), or '' for nobody the record names. */
function writer(by: string, flow: string): string {
  const face = faceOf(by)
  if (!face) return ''
  if (face !== 'builder') return `the ${JOB[face]}`
  return isFlow(by) ? `the builder of ${[tagOf(by.toUpperCase()), flow].filter(Boolean).join(' ')}` : 'a builder'
}
/** The line under the name of a note: who wrote it, and when. */
export function writtenWords(n: NoteText, flow = '', now: Date = new Date()): string {
  const who = writer(n.by, flow), d = day(n.at, now), at = d && `${d === 'today' || d === 'yesterday' ? d : `on ${d}`} at ${clock(n.at)}`
  if (n.kind === 'note') return `What you want every team to know${at && `, written ${at}`}`
  if (n.kind === 'transcript') return `What was said, word for word${at && `, last ${at}`}`
  if (!who && !at) return ''
  return ['Written', who && `by ${who}`, at].filter(Boolean).join(' ')
}

/** The text without the title that stands over it already. */
export function bodyOf(text: string, name: string): string {
  const plain = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase()
  const m = /^\s*#[ \t]+([^\n]*?)(?:[ \t]+#+)?[ \t]*(?:\n|$)/.exec(text.replace(/\r\n?/g, '\n'))
  if (!m) return text
  // a paper of the engine carries its run's number in its title, which says nothing here
  return plain(m[1] as string) === plain(name) || /^(J2 run report|Realization plan)\b/.test(m[1] as string) ? text.replace(/\r\n?/g, '\n').slice(m[0].length) : text
}

/** `departments/<team>/runs/<run>/a/b.md`, as the run itself calls the file: `a/b.md`. */
export const inRun = (path: string): string => path.replace(/^departments\/[^/]+\/runs\/[^/]+\//, '')
