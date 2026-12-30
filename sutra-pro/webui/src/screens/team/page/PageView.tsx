import { useState } from 'react'
import type { ReactElement } from 'react'
import { fetchFileText, fileFrameSrc, siteHref } from '../../../api/teamResult'
import type { ArtifactList, Deliverable } from '../../../api/teamRun'
import { Button, IconButton } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import { Menu } from '../../../components/ui/Menu'
import { PageFrame } from '../../../components/ui/PageFrame'
import { Nothing, Waiting } from '../../../components/ui/States'
import { Wf } from '../../../components/ui/lists'
import { day, clock } from '../../../lib/when'
import { useRun } from '../RunContext'
import { flowsIn } from '../map/nest'
import { useRead } from '../side/useRead'
import { WHOLE_PAGE_DRAFT, changeDraft, parsePageParts } from './pageParts'
import { usePageReload } from './usePageReload'

/** The page among what the run made: the run's own list names it, never a guess from a file's name. */
export const pageOf = (list: ArtifactList | null): Deliverable | null => list?.deliverables.find((d) => d.form === 'page') ?? null

/** The page that the team builds, as far as it is. It is drawn again while the work goes on. */
export function PageView(): ReactElement {
  const { made, state } = useRun()
  const page = pageOf(made)
  if (!made) return <div className="run-one"><Waiting rows={8} label="Loading the page" /></div>
  if (!page) return <div className="run-one"><Nothing title="No page yet" text={state.status === 'running' ? 'It shows here as soon as the first part of it is written.' : 'The run stopped before the first part of it was written.'} /></div>
  return <Live page={page} />
}

function Live({ page }: { page: Deliverable }): ReactElement {
  const { deptId, run, state, chooser } = useRun()
  const drawn = usePageReload(state.status === 'running' && !run)
  const [again, setAgain] = useState(0)
  return (
    <div className="run-one">
      <PageFrame
        title={page.label}
        src={fileFrameSrc(deptId, page.file, run)}
        reload={drawn + again}
        bar={<Newest />}
        tools={
          <>
            {chooser}
            <a className="iconbtn" href={siteHref(deptId, run)} target="_blank" rel="noopener noreferrer" aria-label="Open it in the browser" title="Open it in the browser">
              <Icon name="expand" size={16} />
            </a>
            <IconButton icon="refresh" label="Draw it again" onClick={() => setAgain((n) => n + 1)} />
            {!run && <AskForChange file={page.file} drawn={drawn} />}
          </>
        }
      />
    </div>
  )
}

/** Where the page lives, and which workflow was finished last. */
function Newest(): ReactElement {
  const { nest, hands } = useRun()
  const done = nest ? flowsIn(nest.root).filter((n) => n.state === 'done' && hands.get(n.id)?.to) : []
  const last = done.sort((a, b) => hands.get(b.id)!.to! - hands.get(a.id)!.to!)[0]
  const at = last && hands.get(last.id)!.to!
  return (
    <>
      on this computer only
      {last && at && (
        <>
          . Newest part: <Wf tag={last.tag} name={last.name} />, {day(at) === 'today' ? `at ${clock(at)}` : day(at)}
        </>
      )}
    </>
  )
}

/** Starts a sentence about one part of the page, or about all of it, in the chat. The parts are read from the page itself. */
function AskForChange({ file, drawn }: { file: string; drawn: number }): ReactElement {
  const { deptId, run, ask, archived } = useRun()
  const { read } = useRead(async () => parsePageParts(await fetchFileText(deptId, file, run)), `${file}|${drawn}`)
  const parts = read.status === 'ready' ? read.data : []
  return (
    <Menu
      label="What should change?"
      items={[{ label: 'The whole page', onPick: () => ask(WHOLE_PAGE_DRAFT) }, parts.length > 0 && 'One part of it', ...parts.map((p) => ({ label: p.title, onPick: () => ask(changeDraft(p.title)) }))]}
      trigger={(p) => (
        <Button {...p} small disabled={archived}>
          Ask for a change
        </Button>
      )}
    />
  )
}
