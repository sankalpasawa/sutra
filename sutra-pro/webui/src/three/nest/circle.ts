import type { State } from '../../components/ui/Mark'

/** One circle of the picture: a workflow, a team, or anything else that has a state and may hold others. Nothing here knows about a run. */
export interface NestCircle {
  id: string
  name: string
  /** The short name before the name ("W4"), '' when it has none. */
  tag: string
  state: State
  /** It is made, although its state is that of a thing nobody has begun. */
  made?: boolean
  /** The number of the builder that is at work on it, or waits with it for you, when the record says so. */
  builder?: number
  /** What stands under the name, '' for nothing. */
  word: string
  /** Of the things inside (itself, when it holds none): how many there are, and how many are done. */
  done: number
  total: number
  /** How many files it made. */
  files: number
  /** What the diamonds say when there is room: the name of its only file, or how many. */
  fileWord: string
  /** How much of it is built, 0 to 1: the bright part of its edge, from twelve o'clock. A circle without it has a plain edge. */
  part?: number
  /** It is done, with something left open: its word stands in the colour of what waits for you. */
  open?: boolean
  /** It holds a message you have not read: a dot on its edge. */
  news?: boolean
  kids: readonly NestCircle[]
}

/** The words for a reader who does not see the picture. */
export const sayCircle = (c: NestCircle): string =>
  `${[c.tag, c.name].filter(Boolean).join(' ')}: ${[c.kids.length && /^\d/.test(c.word) ? '' : c.word, c.kids.length ? `${c.done} of ${c.total} done` : '', c.news ? 'a message you have not read' : ''].filter(Boolean).join(', ')}`.replace(/: $/, '')
