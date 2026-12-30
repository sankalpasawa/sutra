import type { NestCircle } from '../../../three/nest/circle'
import { atIt } from '../run/hands'
import type { Hand } from '../run/hands'
import { several } from '../../../lib/words'
import { awaits, flowsIn, isMade, tagOf } from './nest'
import type { NestNode, Through } from './nest'

/** What a run says about its circles, in words. The map, its card and its files view read them here, so they say the same. */

export const fileName = (path: string): string => path.split('/').pop() || path
export const fullName = (n: NestNode): string => [n.tag, n.name].filter(Boolean).join(' ')
export const count = (n: number): string => n.toLocaleString('en-US')
/** What the whole holds, in a few words: "19 workflows", and in a project of several teams "4 teams, 19 workflows". */
export const holds = (root: NestNode): string => [teamsIn(root) ? several(teamsIn(root), 'team') : '', root.total || !teamsIn(root) ? workflows(root.total) : ''].filter(Boolean).join(', ')
export const teamsIn = (n: NestNode): number => n.kids.filter((k) => k.kind === 'team').length
export const workflows = (n: number): string => (n === 1 ? '1 workflow' : `${count(n)} workflows`)

/** The state of one workflow in two or three words. The one that fixed an earlier version says so. */
export function wordOf(n: NestNode, hands: ReadonlyMap<string, Hand>): string {
  const w = n.flow
  if (n.says !== undefined) return n.says
  switch (n.state) {
    case 'live': {
      const no = w && hands.get(w.id)?.builder
      return no ? `Builder ${no}` : 'at work'
    }
    case 'ask':
      return 'needs you'
    case 'bad':
      return w && w.checks.run > w.checks.passed ? `${several(w.checks.run - w.checks.passed, 'check')} failed` : w && atIt(hands, w.id) ? 'being fixed' : 'failed'
    case 'off':
      return w?.later ? `replaced by ${tagOf(w.later)}` : w?.stopped ? 'not needed' : 'replaced'
    default:
  }
  if (n.state === 'done') return !w?.revises || n.kind !== 'flow' ? 'done' : w.cycle ? `fix in round ${w.cycle}` : `fix of ${tagOf(w.revises)}`
  if (n.state === 'stop') return 'stopped'
  if (n.state === 'wait') return 'waiting'
  return w?.status === 'held' ? 'held back' : 'not started'
}

/** What stands at the end of its row: the word of one workflow, or how much of a circle is built. */
export const noteOf = (n: NestNode, hands: ReadonlyMap<string, Hand>): string =>
  n.kids.length === 0 || n.total === 0 ? wordOf(n, hands) : n.kind === 'versions' ? wordOf(n, hands) : `${count(n.done)} of ${count(n.total)}`

/** The files of a circle, each path once: a fix writes the same file again. */
export const filesIn = (n: NestNode): string[] => [...new Set(flowsIn(n).flatMap((f) => (f.flow?.files ?? []).map((x) => x.path)))]

/** The files that a workflow will make, as its plan names them, as long as it has made none. */
export const willMake = (n: NestNode): string[] => (n.kind === 'flow' && n.flow?.files.length === 0 && !isMade(n) ? n.flow.plans : [])
/** One file by its name, several by their number. */
export const filesSaid = (paths: readonly string[]): string => (paths.length === 1 ? fileName(paths[0] as string) : several(paths.length, 'file'))

/** How many files a circle has. The whole run and a team count as their Files tab does, which also has what no workflow names (`made`). */
export const fileCount = (n: NestNode, made: ReadonlyMap<string, number>): number => made.get(n.id) ?? filesIn(n).length

/** The tree of the run as plain circles for the scene. While the work is planned nothing has started, and no circle says so. */
export function circlesOf(root: NestNode, hands: ReadonlyMap<string, Hand>, plan = false, made: ReadonlyMap<string, number> = new Map()): NestCircle {
  const circle = (n: NestNode): NestCircle => {
    const files = fileCount(n, made), no = (n.state === 'live' || n.state === 'ask') && n.flow ? hands.get(n.flow.id)?.builder : undefined
    return {
      id: n.id,
      name: n.name,
      tag: n.tag,
      state: n.state,
      ...(awaits(n) ? { made: true } : {}),
      ...(no ? { builder: no } : {}),
      word: n.kind === 'run' || plan ? '' : noteOf(n, hands),
      done: n.done,
      total: n.total,
      files,
      fileWord: files === 1 ? fileName(filesIn(n)[0] ?? '1 file') : `${files} files`,
      kids: n.kids.map(circle),
    }
  }
  return circle(root)
}

/** Its files in one line for the foot of a card, '' when the record has none of it. */
export function filesLine(n: NestNode, t: Through, ended: boolean, made: ReadonlyMap<string, number> = new Map()): string {
  const files = fileCount(n, made)
  if (n.kind === 'run' || n.kind === 'team') return files ? `${count(files)} ${files === 1 ? 'file' : 'files'}${ended ? '' : ' so far'}` : ''
  const from = t.from.length, by = readersOf(t).length
  return [files ? several(files, 'file') : '', from ? `made from ${count(from)}` : '', by ? `read by ${count(by)}` : ''].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase())
}

/** Who still counts among the readers: a workflow that was replaced reads no more. */
export const readersOf = (t: Through): Through['readers'] => t.readers.filter((r) => r.node.state !== 'off')

/** The sentence over the page while the files of a circle lie open. `picked` is the file that is looked at, '' for all of them. */
export function sentenceOf(n: NestNode, t: Through, picked: string): { h1: string; sub: string } {
  const files = filesIn(n), will = willMake(n), readers = readersOf(t), one = n.kids.length === 0
  const what = filesSaid(files)
  const h1 = files.length === 0 ? (will.length ? `${n.name} will make ${filesSaid(will)}.` : `${n.name} has no file yet.`) : `${n.name} ${n.state === 'live' && one ? 'is making' : n.state === 'live' ? 'makes' : 'made'} ${what}.`
  const read = (k: number, it: string): string => (k === 0 ? `No other workflow reads ${it}.` : `${several(k, 'other workflow')} ${k === 1 ? 'reads' : 'read'} ${it}.`)
  const named = t.from.filter((f) => f.path)
  if (!one) {
    const inn = t.from.length === 0 ? '' : `${several(t.from.length, named.length === t.from.length ? 'file' : 'thing')} ${t.from.length === 1 ? 'comes' : 'come'} in from outside. `
    return { h1, sub: `${inn}${readers.length ? `${several(readers.length, 'workflow')} outside ${readers.length === 1 ? 'reads' : 'read'} what it makes.` : 'Nothing outside reads what it makes.'}` }
  }
  if (picked && files.length > 1) return { h1, sub: read(readers.filter((r) => r.files.includes(picked)).length, fileName(picked)) }
  const from = t.from.length === 0 ? '' : t.from.length === 1 && named[0] ? `Made from ${fileName(named[0].path)}. ` : named.length === t.from.length ? `Made from ${several(named.length, 'file')}. ` : `Made from the work of ${several(new Set(t.from.map((f) => f.by.id)).size, 'other workflow')}. `
  return { h1, sub: `${from}${files.length || readers.length ? read(readers.length, files.length === 0 ? 'its work' : files.length === 1 ? 'it' : 'them') : ''}`.trim() }
}
