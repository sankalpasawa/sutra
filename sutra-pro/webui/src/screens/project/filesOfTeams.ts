import { QUESTIONS, TESTS, listOf } from '../team/files/FileList'
import type { Listed } from '../team/files/FileList'
import { filesOf } from '../team/files/fileTree'
import type { TreeFile } from '../team/files/fileTree'
import type { RunFiles } from '../team/files/useRunFiles'
import { under } from './projectNest'

export interface TeamFiles {
  step: string
  name: string
  files: RunFiles
}

/** The files of all teams as one list: a folder for each team, and the papers, the records and what else can be opened with the team's name. A file of
 *  yours that several teams were given stands in it once. */
export function listOfTeams(teams: readonly TeamFiles[]): Listed {
  const one = teams.length === 1
  const at = (step: string, f: TreeFile, name: string): TreeFile => ({ ...f, path: under(step, f.path), title: f.path, name })
  const lists = teams.map((t) => ({ ...t, list: listOf(t.files) }))
  const yours = lists.flatMap(({ step, files, list }) => list.yours.map((f, i) => ({ ...f, open: under(step, f.open), same: `${f.name}|${files.yours[i]?.size}` })))
  return {
    tree: {
      made: lists.flatMap(({ step, name, list }) => {
        const files = filesOf(list.tree.made).map((f) => at(step, f, f.name))
        return files.length ? [{ id: step, name, files }] : []
      }),
      papers: lists.flatMap(({ step, name, list }) => list.tree.papers.map((f) => at(step, f, one ? f.name : `${f.name} of ${name}`))),
      records: lists.flatMap(({ step, name, list }) => list.tree.records.map((f) => at(step, f, one ? f.name : `${name}: ${f.name}`))),
    },
    yours: yours.filter((f, i) => yours.findIndex((x) => x.same === f.same) === i),
    about: lists.flatMap(({ step, name, list }) =>
      list.about.map((a) => ({ ...a, open: under(step, a.open), name: one ? a.name : a.open === TESTS ? `Tests of ${name}` : a.open === QUESTIONS ? `Asked in ${name}` : a.name })),
    ),
  }
}
