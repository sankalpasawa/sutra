import { useEffect, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../../api/client'
import { deptsOf, fetchProjectSnapshot } from '../../../api/project'
import { fetchFileContent, saveInstructions } from '../../../api/projectContext'
import type { ContextPreview, CtxFile, Instructions } from '../../../api/projectContext'
import { Button, LinkButton } from '../../../components/ui/Button'
import { TextBody } from '../../../components/ui/FileBody'
import { Fold } from '../../../components/ui/Fold'
import { Icon } from '../../../components/ui/Icon'
import { Page, SidePanel } from '../../../components/ui/Page'
import { Failed, Nothing, Waiting } from '../../../components/ui/States'
import { UndoToast } from '../../../components/ui/Toast'
import { Select } from '../../../components/ui/controls'
import { Title } from '../../../components/ui/lists'
import { useProjectContext } from '../../../hooks/useProjectContext'
import { useTeamList } from '../../../hooks/useTeamList'
import { useTeamDept } from '../../../hooks/useTeamRun'
import { knowsRoute, projectRoute, teamRoute } from '../../../lib/routes'
import { fileKind } from '../../../lib/files'
import { useKept } from '../../../lib/keptRequest'
import { NotRead, Coming } from '../side/parts'
import { useRead } from '../../../hooks/useRead'
import { KnowsFiles } from './KnowsFiles'
import { KnowsMemory } from './KnowsMemory'
import { useTakeOut } from './useTakeOut'
import '../../../styles/run-side.css'

const LABEL = 'What the team knows'

/** `/team/:deptId/knows`: what every request of a project begins with. With `?project=` it is reached from a project of several teams: the way back leads
 *  there, and the other teams can be chosen. */
export function TeamKnows(): ReactElement {
  const { deptId = '' } = useParams()
  const [params] = useSearchParams()
  const project = params.get('project') ?? ''
  const { read, reload } = useTeamDept(deptId)
  const whole = useRead(async () => (project ? fetchProjectSnapshot(project) : null), project)
  const from = whole.read.status === 'ready' ? whole.read.data : null
  if (read.status === 'missing')
    return (
      <Nothing title={`There is no project called ${deptId}`.trim()} text="It may have been deleted, or the link is out of date.">
        <LinkButton to="/work">All projects</LinkButton>
      </Nothing>
    )
  if (read.status === 'error') return <Failed title="This project could not be read" error={read.error} onRetry={reload} />
  const name = read.status === 'ready' ? read.dept.name || deptId : ''
  return (
    <KnowsPage
      key={deptId}
      deptId={deptId}
      name={name}
      crumbs={[
        { label: 'All projects', to: '/work' },
        ...(from ? [{ label: from.project.title || 'The project', to: projectRoute(project) }] : []),
        { label: name || '…', to: teamRoute(deptId) },
      ]}
      actions={from && <OtherTeam deptId={deptId} name={name} project={project} of={deptsOf(from.nodes)} />}
    />
  )
}

function OtherTeam({ deptId, name, project, of }: { deptId: string; name: string; project: string; of: readonly string[] }): ReactElement | null {
  const go = useNavigate()
  const { teams } = useTeamList()
  if (of.length < 2) return null
  return <Select label="Which team" value={deptId} onChange={(id) => go(knowsRoute(id, project), { replace: true })} options={of.map((id) => ({ value: id, label: (id === deptId ? name : teams.find((t) => t.id === id)?.name) || id }))} />
}

/** The files, the rules and the remembered facts of one project, each with a switch, and the very text that goes to the model. */
export function KnowsPage({ deptId, name, crumbs, actions }: { deptId: string; name: string; crumbs: ReadonlyArray<{ label: string; to: string }>; actions?: ReactNode }): ReactElement {
  const { state, reload } = useProjectContext(deptId)
  const [shown, setShown] = useState<CtxFile | null>(null)
  const out = useTakeOut(reload)
  return (
    <Page
      label={LABEL}
      crumbs={crumbs}
      title={LABEL}
      actions={actions}
      h1="What the team knows before it begins."
      sub={`It holds for every request${name ? ` in ${name}` : ''}. Switch off what it should leave alone.`}
      right={shown && <FileText key={shown.id} deptId={deptId} file={shown} onClose={() => setShown(null)} />}
    >
      {state.status === 'loading' ? (
        <Waiting rows={5} label="Loading what the team knows" />
      ) : state.status === 'error' ? (
        <Failed title="What the team knows could not be read" error={state.error} onRetry={reload} />
      ) : (
        <>
          <div className="kn-cols">
            <KnowsFiles deptId={deptId} files={state.data.files} out={out} reload={reload} onShow={setShown} shown={shown?.id ?? ''} />
            <Rules deptId={deptId} rules={state.data.instructions} reload={reload} />
            <KnowsMemory deptId={deptId} memory={state.data.memory} out={out} reload={reload} />
          </div>
          <Sent context={state.data.context} />
        </>
      )}
      {out.waiting && <UndoToast key={out.waiting.key} text={out.waiting.text} onUndo={out.undo} onGone={() => void out.settle()} />}
    </Page>
  )
}

/** The rules, as one text. What you wrote and did not save is there again when you come back, with the version that you wrote it over in front of it: when
 *  the saved rules are newer by then, that is said, and you choose. */
function Rules({ deptId, rules, reload }: { deptId: string; rules: Instructions; reload: () => void }): ReactElement {
  const [now, setNow] = useState(rules)
  const [kept, setKept] = useKept(`rules-${deptId}`, 'text', '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => setNow(rules), [rules])
  const cut = kept.indexOf('\n'), mine = cut >= 0
  const text = mine ? kept.slice(cut + 1) : now.text, over = mine ? kept.slice(0, cut) : now.rev
  const changed = text !== now.text, newer = changed && over !== now.rev
  const write = (words: string, rev: string): void => setKept(words === now.text ? '' : `${rev}\n${words}`)

  async function save(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      const got = await saveInstructions(deptId, text, over || undefined)
      // at once, so that the box never shows the rules of before for a moment
      flushSync(() => setNow(got))
      setKept((was) => (was === kept ? '' : `${got.rev}\n${was.slice(was.indexOf('\n') + 1)}`))
      setSaved(true)
      reload()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) reload()
      else setError(err instanceof Error && err.message ? err.message : 'The rules could not be saved. Try again.')
    } finally {
      setBusy(false)
    }
  }
  const choose = (words: string): void => {
    setError('')
    write(words, now.rev)
  }
  const most = rules.maxChars
  const says = [changed ? 'Not saved yet' : saved ? 'Saved' : '', text.length > most * 0.9 ? `${text.length.toLocaleString('en-US')} of ${most.toLocaleString('en-US')} characters` : ''].filter(Boolean).join(', ')

  return (
    <section aria-label="Your rules">
      <Title>Your rules</Title>
      <p id="kn-rules" className="k-t13 k-m">
        Write them as you would tell a person.
      </p>
      <textarea
        className="k-in"
        rows={9}
        aria-label="Your rules"
        aria-describedby="kn-rules"
        maxLength={most}
        value={text}
        onChange={(e) => {
          write(e.target.value, over)
          setSaved(false)
        }}
      />
      {newer && (
        <div className="k-row rs-unread" role="alert">
          <span className="k-gr k-t13">The saved rules are newer than yours: they were changed somewhere else.</span>
          <Button small onClick={() => choose(now.text)}>
            Show those
          </Button>
          <Button small look="ghost" onClick={() => choose(text)}>
            Keep mine
          </Button>
        </div>
      )}
      <div className="k-row kn-save">
        <span className={`k-gr k-t13 ${error ? 'k-bad' : 'k-m'}`} role={error ? 'alert' : 'status'}>
          {error || says}
        </span>
        <Button look="primary" disabled={busy || !changed || newer} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </section>
  )
}

const words = (text: string): number => (text.match(/\S+/g) ?? []).length
const about = (n: number): string => (n < 100 ? `${n} ${n === 1 ? 'word' : 'words'}` : `about ${(Math.round(n / 50) * 50).toLocaleString('en-US')} words`)

/** The very text that goes along, folded away under how long it is. */
function Sent({ context }: { context: ContextPreview }): ReactElement {
  const [open, setOpen] = useState(false)
  const chat = [context.chatStable, context.chatContext].filter(Boolean).join('\n\n')
  const n = words(context.runBlock)
  const cut = context.parts.filter((p) => p.cut).map((p) => p.name)
  return (
    <section className="kn-sent">
      <button type="button" className="rs-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="right" size={14} />
        <span>What goes to the model with each request</span>
        <span className="k-gr k-t13 k-m">{context.off ? 'nothing: it is switched off on this computer' : n === 0 ? 'nothing yet' : about(n)}</span>
      </button>
      <Fold open={open}>
        <div className="kn-sent-in">
          {context.mode === 'excerpts' && <p className="k-t13 k-m">Your files are too long to go along whole. Each request gets the parts that fit it best.</p>}
          {cut.length > 0 && <p className="k-t13 k-m">Shortened: {cut.join(', ')}.</p>}
          <Said title="With a request" text={context.runBlock} />
          {chat !== context.runBlock && <Said title={`With a message in the chat, ${about(words(chat))}`} text={chat} />}
        </div>
      </Fold>
    </section>
  )
}
const Said = ({ title, text }: { title: string; text: string }): ReactElement => (
  <div>
    <h3>{title}</h3>
    <pre className="k-cd" tabIndex={0} aria-label={title}>
      {text || 'Nothing: there is no file, no rule and nothing remembered.'}
    </pre>
  </div>
)

/** A page is read here as its text: it runs nowhere but in the frame of the run that made it. */
const kindOf = (name: string): 'markdown' | 'text' | 'code' | 'table' | 'json' => {
  const kind = fileKind(name)
  return kind === 'frame' || kind === 'image' || kind === 'download' ? 'text' : kind
}

/** The words of one file, beside the page. */
function FileText({ deptId, file, onClose }: { deptId: string; file: CtxFile; onClose: () => void }): ReactElement {
  const { read, again } = useRead(() => fetchFileContent(deptId, file.id), file.id)
  return (
    <SidePanel label={file.name} sign={<Icon name="file" size={16} />} title={file.name} onClose={onClose}>
      {read.status === 'loading' ? (
        <Coming label="Loading the file" />
      ) : read.status === 'failed' ? (
        <NotRead what="This file" onRetry={again} />
      ) : (
        <>
          {read.data.truncated && <p className="k-t13 k-m">It is long. These are its first {read.data.chars.toLocaleString('en-US')} characters.</p>}
          <TextBody kind={kindOf(file.name)} file={file.name} text={read.data.text} complete={!read.data.truncated} />
        </>
      )}
    </SidePanel>
  )
}
