import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { fetchFileText, fileFrameSrc } from '../../../api/teamResult'
import type { ArtifactList, Deliverable } from '../../../api/teamRun'
import { Button, IconButton } from '../../../components/ui/Button'
import { Icon } from '../../../components/ui/Icon'
import { Menu } from '../../../components/ui/Menu'
import { PageFrame } from '../../../components/ui/PageFrame'
import { Nothing, Waiting } from '../../../components/ui/States'
import { Wf } from '../../../components/ui/lists'
import { hasScripts } from '../../../lib/files'
import { day, clock } from '../../../lib/when'
import { several } from '../../../lib/words'
import { useRun } from '../RunContext'
import { isKept, pageAmong } from '../files/fileTree'
import { awaits, flowsIn, isMade } from '../map/nest'
import type { Nest, NestNode } from '../map/nest'
import { fullName, wordOf } from '../map/words'
import type { Hand } from '../run/hands'
import { useRead } from '../../../hooks/useRead'
import { WHOLE_PAGE_DRAFT, changeDraft, parsePageParts } from './pageParts'
import { usePageReload } from './usePageReload'

/** The page among what the run made: the one that its list calls a page, else the first page of the folder that it made. */
export const pageOf = (list: ArtifactList | null): Deliverable | null => list?.deliverables.find((d) => d.form === 'page') ?? pageAmong(list?.deliverables.filter((d) => !isKept(d.file)) ?? [])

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
  const { read } = useRead(() => fetchFileText(deptId, page.file, run), `${page.file}|${drawn}`)
  const source = read.status === 'ready' ? read.data : '', src = fileFrameSrc(deptId, page.file, run)
  return (
    <div className="run-one">
      <PageFrame
        title={page.label}
        src={src}
        reload={drawn + again}
        scripted={hasScripts(source)}
        bar={<Newest />}
        tools={
          <>
            {chooser}
            <a className="iconbtn" href={src} target="_blank" rel="noopener noreferrer" aria-label="Open it in the browser" title="Open it in the browser">
              <Icon name="expand" size={16} />
            </a>
            <IconButton icon="refresh" label="Draw it again" onClick={() => setAgain((n) => n + 1)} />
            {!run && <AskForChange source={source} />}
          </>
        }
      />
    </div>
  )
}

/** The workflows that are not built yet, each with who has it or what it waits for: what the page has not got so far. */
function missing(nest: Nest, hands: ReadonlyMap<string, Hand>): string[] {
  const open = flowsIn(nest.root).filter((n) => !isMade(n))
  const note = (n: NestNode): string => {
    if (n.state === 'live') return hands.has(n.id) ? `Builder ${hands.get(n.id)!.builder}` : 'at work'
    if (n.state !== 'next') return wordOf(n, hands)
    const before = (n.flow?.reads ?? []).map((id) => nest.byId.get(id)).filter((x) => x && !isMade(x)).map((x) => x!.tag)
    return before.length ? `waits for ${before.join(' and ')}` : 'not started'
  }
  return open.map((n) => `${fullName(n)} (${note(n)})`)
}

/** Where the page lives, how much of it is still missing (the plan has all of it), and which workflow was finished last. */
function Newest(): ReactElement {
  const { nest, hands, go } = useRun()
  const done = nest ? flowsIn(nest.root).filter((n) => (n.state === 'done' || awaits(n)) && hands.get(n.id)?.to) : []
  const last = done.sort((a, b) => hands.get(b.id)!.to! - hands.get(a.id)!.to!)[0]
  const at = last && hands.get(last.id)!.to!, left = nest ? missing(nest, hands) : []
  return (
    <span className="pf-line">
      <span className="pf-where">on this computer only{(left.length > 0 || at) && '. '}</span>
      {left.length > 0 && (
        <span>
          <button type="button" className="k-lk blue" title={left.join('\n')} onClick={() => go({ tab: 'plan', at: '' })}>
            {several(left.length, 'part')} to go
          </button>
          {at && '. '}
        </span>
      )}
      {last && at && (
        <>
          <span>Newest: </span>
          <span className="pf-name" title={fullName(last)}>
            <Wf tag={last.tag} name={last.name} />
          </span>
          <span>, {day(at) === 'today' ? `at ${clock(at)}` : day(at)}</span>
        </>
      )}
    </span>
  )
}

/** Starts a sentence about one part of the page, or about all of it, in the chat. The parts are read from the page itself. */
function AskForChange({ source }: { source: string }): ReactElement {
  const { ask, archived } = useRun()
  const parts = useMemo(() => parsePageParts(source), [source])
  const whole = (): void => ask(WHOLE_PAGE_DRAFT)
  if (parts.length === 0)
    return (
      <Button small disabled={archived} onClick={whole}>
        Ask for a change
      </Button>
    )
  return (
    <Menu
      label="What should change?"
      items={[{ label: 'The whole page', onPick: whole }, 'One part of it', ...parts.map((p) => ({ label: p.title, onPick: () => ask(changeDraft(p.title)) }))]}
      trigger={(p) => (
        <Button {...p} small disabled={archived}>
          Ask for a change
        </Button>
      )}
    />
  )
}
