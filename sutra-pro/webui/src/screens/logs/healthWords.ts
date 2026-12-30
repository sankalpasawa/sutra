import type { DoctorCheck, DoctorReport } from '../../api/logs'
import type { State } from '../../components/ui/Mark'
import { clock, day } from '../../lib/when'

/** What each check is called here, why it matters, and how to put it right, in plain words. The app's own finding stands under them. */
const WORDS: Record<string, { name: string; about: string; todo: string }> = {
  python: { name: 'Python', about: 'The app and the programs of the teams run on it.', todo: 'Install Sutra Pro again. It brings the right version.' },
  data_dir: { name: 'Data folder', about: 'Your projects, chats and settings are in it.', todo: 'Make sure this folder can be written to, and that only you can open it.' },
  disk: { name: 'Room on the disk', about: 'A run needs room for its files.', todo: 'Make at least 1 GB free on this disk.' },
  database: { name: 'Database', about: 'It holds every project, chat and step.', todo: 'Close the app and bring back your last safe copy. If the database is from a newer app, update this one.' },
  env_file: { name: 'File with the keys', about: 'Nobody else on this computer should be able to read it.', todo: 'Let only yourself open this file.' },
  claude: { name: 'Claude Code', about: 'It plans, builds and talks to you.', todo: 'Set it up and sign in with your plan.' },
  codex: { name: 'Codex', about: 'It can step in when Claude cannot.', todo: 'Set it up and sign in with your plan, or leave it: one model is enough.' },
  gh: { name: 'GitHub', about: 'Only the GitHub tool uses it.', todo: 'Sign in to the GitHub tool, if you want to use it.' },
  chrome: { name: 'Chrome', about: 'The Reviewer looks at pages with it. Without it, only the code is read and there are no pictures.', todo: 'Install Google Chrome, then press “Check again”.' },
  port: { name: 'Address', about: 'The app answers there, on this computer only.', todo: 'Close the other programs that use these addresses, then start the app again.' },
  instance: { name: 'One app only', about: 'Two apps on the same data would disturb each other.', todo: 'Close the other one.' },
  library: { name: 'Library', about: 'The templates that came with the app.', todo: 'Start the app again. It brings back what is missing.' },
  browser: { name: 'Browser', about: 'The pages of a run open in it.', todo: 'If a page looks wrong, open it in Chrome.' },
  settings: { name: 'Locked settings', about: 'The file with what no page can change.', todo: 'Put the file right by hand, then press “Check again”.' },
}
const wordsOf = (c: DoctorCheck): { name: string; about: string; todo: string } => WORDS[c.id] ?? { name: c.title, about: '', todo: '' }
export const checkName = (c: DoctorCheck): string => wordsOf(c).name
export const checkAbout = (c: DoctorCheck): string => wordsOf(c).about
export const checkTodo = (c: DoctorCheck): string => wordsOf(c).todo

/** Pure: what a good check found, in a few plain words. A sentence it does not know stays as the app wrote it. */
export function checkFound(c: DoctorCheck): string {
  const d = c.detail
  if (!d) return checkAbout(c)
  if (c.status !== 'ok') return d
  const signedIn = /^(\S+) signed in/.exec(d)
  if (signedIn) return `signed in, version ${signedIn[1]}`
  const schema = /^schema version (\d+)/.exec(d)
  if (schema) return `in order, version ${schema[1]}`
  if (c.id === 'python') return /^\d/.test(d) ? `version ${d}` : d
  if (c.id === 'data_dir' && d.includes('writable')) return 'can be read and written'
  if (c.id === 'env_file' && d.includes('mode 600')) return 'only you can read it'
  if (c.id === 'env_file' && d.startsWith('none')) return 'none, and none is needed'
  if (c.id === 'chrome') return 'found on this computer'
  if (c.id === 'instance') return 'no second one is open'
  if (c.id === 'settings') return d.startsWith('valid') ? 'in order' : 'in order, and real mail can go out'
  return d.replace(/ \(D\d+\)$/, '')
}

export const needsLook = (c: DoctorCheck): boolean => c.status === 'fail' || c.status === 'warn'
export const checkMark = (c: DoctorCheck): State => (c.status === 'fail' ? 'bad' : c.status === 'warn' ? 'ask' : c.status === 'ok' ? 'done' : 'off')
/** The page where a problem is put right, when this app has one. */
export const checkLink = (c: DoctorCheck): string | null => (c.id === 'claude' || c.id === 'codex' ? `/settings?group=models&install=${c.id}` : null)

const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
/** Pure: the sentence of the page. */
export function healthHead(d: DoctorReport): { h1: string; sub: string } {
  const bad = d.checks.filter((c) => c.status === 'fail').length
  const look = d.checks.filter(needsLook).length
  const n = d.checks.length
  const at = d.checkedAt ? ` ${day(d.checkedAt) === 'today' ? '' : `${day(d.checkedAt)} `}at ${clock(d.checkedAt)}` : ''
  const many = NUMBER[look] ?? String(look)
  return {
    h1: n === 0 ? 'Nothing was checked.' : look === 0 ? 'Everything works.' : `${many} ${look === 1 ? 'thing' : 'things'} ${bad > 0 ? 'to put right' : 'to look at'}.${look < n ? ' The rest works.' : ''}`,
    sub: n === 0 ? 'Press “Check again”.' : `${n} ${n === 1 ? 'thing was' : 'things were'} checked${at}. No check asks a model, so none costs anything.`,
  }
}
