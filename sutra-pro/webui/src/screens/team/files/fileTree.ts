import type { FileList, RunFile } from '../../../api/teamResult'
import type { TeamState } from '../../../api/teamRun'
import { baseName } from '../../../lib/files'
import { flowsIn } from '../map/nest'
import type { Nest, NestNode } from '../map/nest'
import { atIt } from '../run/hands'
import type { Hand } from '../run/hands'

export interface TreeFile {
  path: string
  name: string
  /** What a pointer reads over the name, when it is not the path. */
  title?: string
  /** The workflow that wrote it last; null for a file that no workflow of the record names. */
  by: NestNode | null
  /** You changed it in the project folder after the team saved it. */
  yours: boolean
}
export interface Folder {
  id: string
  name: string
  files: TreeFile[]
}
export interface FileTree {
  /** The workflows' files: one folder for each circle that holds others, and the files of the single ones after each other. */
  made: Array<Folder | TreeFile>
  /** The plan on paper: the charter and the design documents. */
  papers: TreeFile[]
  /** What the run wrote down about itself. */
  records: TreeFile[]
}

export const isFolder = (x: Folder | TreeFile): x is Folder => 'files' in x
export const filesOf = (made: ReadonlyArray<Folder | TreeFile>): TreeFile[] => made.flatMap((x) => (isFolder(x) ? x.files : [x]))

export const allOf = (t: FileTree): TreeFile[] => [...filesOf(t.made), ...t.papers, ...t.records]

/** The charter as the engine keeps it. */
export const CHARTER = 'goal.json'
/** What an older engine put beside a result: its records once more, its plan as a text, and the builds before the last one with their pictures. */
const KEPT = /^(agent\/(audits\/A-\d+|conditions|goal|receipts|workflows)\.json|realization\.md|site\/([\w-]+-)?v\d+\.\w+|site\/shots\/.+)$/
export const isKept = (path: string): boolean => KEPT.test(path)
/** A file as a list of the run names it. */
type Named = Pick<RunFile, 'file' | 'name' | 'workflows'>
const isPaper = (f: Named, docs: ReadonlySet<string>): boolean => f.file === CHARTER || docs.has(f.file)

/** Every file of a run once, under the workflow that wrote it last. The record of the workflows says who wrote what; the list of artifacts adds what no
 *  workflow names, the papers and the records. */
export function fileTree(nest: Nest | null, list: { [K in keyof FileList]: readonly Named[] } | null, state: Pick<TeamState, 'docsetFiles' | 'folderChanged'>): FileTree {
  const changed = new Set(state.folderChanged?.files ?? [])
  const docs = new Map(state.docsetFiles.map((d) => [d.md, d.label]))
  const named = new Set(docs.keys())
  const listed = [...(list?.deliverables ?? []), ...(list?.records ?? [])]
  const row = (path: string, by: NestNode | null, name = baseName(path)): TreeFile => ({ path, name, by, yours: changed.has(path) })

  const flows = nest ? flowsIn(nest.root) : []
  const last = new Map(flows.flatMap((n) => (n.flow?.files ?? []).map((f) => [f.path, n] as const)))
  const papers = [...listed, ...[...last.keys()].map((file): Named => ({ file, name: baseName(file) }))].filter((f) => isPaper(f, named))
  for (const p of papers) last.delete(p.file)
  const under = (node: NestNode): TreeFile[] => flowsIn(node).flatMap((n) => (n.flow?.files ?? []).filter((f) => last.get(f.path) === n).map((f) => row(f.path, n)))
  const made = (nest?.root.kids ?? []).flatMap((n): Array<Folder | TreeFile> => {
    const files = under(n)
    return n.kids.length > 0 && n.kind !== 'versions' ? (files.length ? [{ id: n.id, name: n.name, files }] : []) : files
  })
  const rest = (list?.deliverables ?? []).filter((f) => !last.has(f.file) && !isPaper(f, named) && !isKept(f.file))
  const kept = (list?.deliverables ?? []).filter((f) => !last.has(f.file) && !isPaper(f, named) && isKept(f.file))
  made.push(...rest.map((f) => row(f.file, nest?.byId.get(f.workflows?.at(-1) ?? '') ?? null)))
  return {
    made,
    papers: papers.map((f) => row(f.file, null, docs.get(f.file) || (f.file === CHARTER ? 'Charter' : f.name))).filter((f, i, all) => all.findIndex((x) => x.path === f.path) === i),
    records: [...(list?.records ?? []).filter((f) => !last.has(f.file) && !isPaper(f, named)), ...kept].map((f) => row(f.file, null, f.name)),
  }
}

/** How many files the team made: the number over them on the Files tab, for every other place that says it. */
export const madeCount = (nest: Nest | null, made: { deliverables: readonly Named[] } | null, state: Pick<TeamState, 'docsetFiles' | 'folderChanged'>): number =>
  filesOf(fileTree(nest, made && { deliverables: made.deliverables, records: [] }, state).made).length

/** The files that are the result of a run: what it delivered, without the papers of the plan and what the engine keeps. A run that made nothing but its
 *  papers has those. */
export function resultsOf<F extends { file: string }>(delivered: readonly F[], docs: TeamState['docsetFiles']): F[] {
  const papers = new Set([CHARTER, ...docs.map((d) => d.md)])
  const own = delivered.filter((f) => !isKept(f.file)), made = own.filter((f) => !papers.has(f.file))
  return made.length ? made : own
}

/** The page among them: the `index.html` that lies highest, alone or in the folder of the result; null when there is none. */
export function pageAmong<F extends { file: string }>(files: readonly F[]): F | null {
  const depth = (f: F): number => f.file.split(/[\\/]/).length
  return [...files].filter((f) => /(^|[\\/])index\.html?$/i.test(f.file)).sort((a, b) => depth(a) - depth(b))[0] ?? null
}

/** The file that is open before one was picked: of the workflow that a builder has been at for the longest time, else the first result of a run
 *  that is ready, else the one that was written last, else the first that the run made. */
export function firstFile(tree: FileTree, hands: ReadonlyMap<string, Hand>, results: readonly RunFile[], ready: boolean): string {
  const files = filesOf(tree.made)
  const began = (f: TreeFile): number => hands.get(f.by?.id ?? '')?.from ?? Infinity
  const live = files.filter((f) => atIt(hands, f.by?.id ?? '')).sort((a, b) => began(a) - began(b))[0]
  const result = ready && files.find((f) => results.some((r) => r.file === f.path))
  const wrote = (f: TreeFile): string => f.by?.flow?.files.find((x) => x.path === f.path)?.t ?? ''
  const last = files.reduce<TreeFile | undefined>((a, f) => (wrote(f) > (a ? wrote(a) : '') ? f : a), undefined)
  return (live || result || last || files[0] || tree.papers[0])?.path ?? ''
}
