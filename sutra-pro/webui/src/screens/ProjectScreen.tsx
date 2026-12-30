import type { ReactElement, ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { ArchivedBanner } from '../components/ArchivedBanner'
import { LinkButton } from '../components/ui/Button'
import { Failed, Nothing, Waiting } from '../components/ui/States'
import { useArchivedBanner } from '../hooks/useArchivedBanner'
import { useProjectDetail } from '../hooks/useProjectDetail'
import type { ProjectData } from '../hooks/useProjectDetail'
import { ProjectBar } from './project/ProjectBar'
import { ProjectContext } from './project/ProjectContext'
import { ProjectFiles } from './project/ProjectFiles'
import { ProjectPage } from './project/ProjectPage'
import { ProjectPlan } from './project/ProjectPlan'
import { ProjectSide } from './project/ProjectSide'
import { listed } from './project/projectText'
import { useProjectPage } from './project/useProjectPage'
import { RunContext } from './team/RunContext'
import { MapView } from './team/map/MapView'
import { Headline } from './team/run/Headline'
import { Strip } from './team/run/Strip'
import { NotRead } from './team/side/parts'
import '../styles/project-page.css'
import '../styles/run.css'

/** The page of a project with several teams, `/project/:id`: the page of a run one level up. Its teams are circles in the project's circle, and each has
 *  its own run; what the page shows is added up from them (project/useProjectPage). The address is project/projectView.ts. */
export function ProjectScreen(): ReactElement {
  const { id } = useParams()
  const { state, reload } = useProjectDetail(id)
  if (state.status === 'loading') return <Whole><Waiting rows={6} label="Loading the project…" /></Whole>
  if (state.status === 'missing')
    return (
      <Whole>
        <Nothing title="There is no such project" text="It may have been deleted, or the link is out of date.">
          <LinkButton to="/work">See all projects</LinkButton>
        </Nothing>
      </Whole>
    )
  if (state.status === 'error')
    return (
      <Whole>
        <Failed title="This project could not be read" text={state.message} onRetry={reload} />
      </Whole>
    )
  return <OneProject key={state.data.snapshot.project.id} data={state.data} reload={reload} />
}

/** A page that holds only one thing: what is awaited, missing or broken. */
const Whole = ({ children }: { children: ReactNode }): ReactElement => <div className="run-whole">{children}</div>

function OneProject({ data, reload }: { data: ProjectData; reload: () => void }): ReactElement {
  const { project, hasPage, words } = useProjectPage(data, reload)
  const archived = useArchivedBanner()
  const { whole, name, names, ready, lost } = project, { view, standing, state } = whole
  // the sentence, the step, the tabs and the chat are all worked out from the teams: none of them is said before they are read
  if (!ready) return <Whole><Waiting rows={6} label="Loading what the teams did" /></Whole>
  return (
    <ProjectContext.Provider value={project}>
      <RunContext.Provider value={whole}>
        <div className="k-screen">
          <section className="k-pg" aria-label={name}>
            <ProjectBar hasPage={hasPage} />
            <ArchivedBanner archived={archived.archived} note={archived.note} />
            <Headline standing={standing} words={view.tab === 'map' ? words : null} usd={state.usd} worked={whole.worked ?? null} />
            {lost.length > 0 && <div className="pj-lost"><NotRead what={listed(lost.map((step) => names.get(step) as string))} more="The numbers here are without it." onRetry={project.reload} /></div>}
            <div className="run-body" data-tab={view.tab}>
              {view.tab === 'page' ? <ProjectPage /> : view.tab === 'plan' ? <ProjectPlan /> : view.tab === 'files' ? <ProjectFiles /> : <MapView />}
            </div>
            <Strip live={standing.kind === 'working' || standing.kind === 'asks'} />
          </section>
          <ProjectSide />
        </div>
      </RunContext.Provider>
    </ProjectContext.Provider>
  )
}
