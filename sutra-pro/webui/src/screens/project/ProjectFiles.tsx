import { useMemo } from 'react'
import type { ReactElement } from 'react'
import { Failed, Nothing, Waiting } from '../../components/ui/States'
import { FileList } from '../team/files/FileList'
import { Open } from '../team/files/FilesView'
import { isReady } from '../team/phase'
import { fileTree, firstFile } from '../team/files/fileTree'
import { readRunFiles } from '../team/files/useRunFiles'
import { NotRead } from '../team/side/parts'
import { useRead } from '../team/side/useRead'
import { stampOf } from '../team/side/words'
import { OfTeam, useProject } from './ProjectContext'
import { changedIn, listOfTeams } from './filesOfTeams'
import type { TeamFiles } from './filesOfTeams'
import { isActive, split, under } from './projectNest'
import { listed } from '../../lib/words'
import '../../styles/run-files.css'

/** The files of all teams, a folder for each, and beside them the one that is open. */
export function ProjectFiles(): ReactElement {
  const { steps, names, teams, messages, runOf, whole: { view, go } } = useProject()
  const runs = steps.flatMap((n) => {
    const run = runOf(n.id)
    return run ? [{ step: n.id, run }] : []
  })
  // each team is read on its own: one that does not answer leaves out its own files, and the page says so
  const { read, again } = useRead(
    async () => {
      let why: unknown
      const got = await Promise.all(runs.map(async ({ step, run }) => [step, await readRunFiles(run.deptId, run.run).catch((err: unknown) => ((why = err), null))] as const))
      if (got.every(([, files]) => files === null)) throw why
      return new Map(got)
    },
    runs.map(({ step, run }) => `${step}|${stampOf(run.state)}`).join(),
  )
  const all = useMemo(
    () => (read.status === 'ready' ? runs.flatMap(({ step, run }): TeamFiles[] => {
      const got = read.data.get(step)
      return got ? [{ step, name: run.name, files: { ...got, tree: fileTree(run.nest, got.list, run.state) } }] : []
    }) : []),
    // the runs are made anew with each read of the teams, and only then
    [read, teams],
  )
  if (runs.length === 0) return <div className="rf-one"><Nothing title="No files yet" text="Each file stands here as soon as a team saves it." /></div>
  if (read.status === 'failed') return <div className="rf-one"><Failed title="The files could not be read" error={read.error} onRetry={again} /></div>
  if (read.status === 'loading') return <div className="rf-one"><Waiting rows={8} label="Loading the files" /></div>

  const at = split(view.at).key
  const first = (of: readonly TeamFiles[]): string => of.map((t) => under(t.step, firstFile(t.files.tree, runOf(t.step)!.hands, t.files.list.deliverables, isReady(runOf(t.step)!.state)))).find(Boolean) ?? ''
  // the team that was asked for, else one that is at work, else the first that made something
  const open = view.file || first(all.filter((t) => t.step === at)) || first(all.filter((t) => steps.some((n) => n.id === t.step && isActive(n)))) || first(all)
  const lost = runs.filter(({ step }) => !all.some((t) => t.step === step)).map(({ run }) => run.name)
  const shown = split(open), team = all.find((t) => t.step === shown.key) ?? all[0]
  return (
    <>
    {lost.length > 0 && <div className="pj-lost"><NotRead what={`The files of ${listed(lost)}`} onRetry={again} /></div>}
    <div className="rf">
      <FileList files={{ ...listOfTeams(all), changed: changedIn(messages, names) }} open={open} onOpen={(file) => go({ file })} by="Made by the teams" at={at} />
      {team && (
        <OfTeam step={team.step}>
          <Open key={open} files={team.files} open={team.step === shown.key ? shown.id : open} />
        </OfTeam>
      )}
    </div>
    </>
  )
}
