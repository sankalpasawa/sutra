import { Fragment, useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { libraryRoute } from '../../lib/routes'
import { libraryEntry } from '../library/libraryParams'
import { ApiError } from '../../api/client'
import { fetchDeliverableRecord, fetchPartRecord } from '../../api/teamRun'
import type { DeliverableRecord, PartHow, PartRecord, RecordLine, StudioPart, TeamState } from '../../api/teamRun'
import { ActionChip, tooFewWords } from '../library/ActionChip'
import { Icon } from '../../components/ui/Icon'
import { QuestionList } from './RunBoard'
import { TeamAvatar } from './TeamAvatar'
import { PERSONAS, plain } from './persona'
import { noun, partStateWords } from './phase'

/** What the drawer shows: one part of the plan, or one thing the team made. */
export type DrawerSubject = { kind: 'part'; sec: string } | { kind: 'art'; name: string; label: string; file: string }

type Load<T> = { status: 'loading' } | { status: 'none' } | { status: 'error' } | { status: 'ready'; record: T }

const MARK = (met: boolean | null): string => (met === true ? '✓' : met === false ? '✗' : '•')

function Lines({ rows }: { rows: RecordLine[] }): ReactElement {
  return (
    <ul className="team-rec-list">
      {rows.map((o, i) => (
        <li key={i}>
          <i className={`team-mark ${o.met === true ? 'y' : o.met === false ? 'n' : 'w'}`} aria-hidden="true">
            {MARK(o.met)}
          </i>
          <span>{plain(o.text)}</span>
        </li>
      ))}
    </ul>
  )
}

function Row({ n, title, children }: { n: string | number; title: string; children: ReactElement | ReactElement[] }): ReactElement {
  return (
    <div className="team-rec-row">
      <span className="team-rec-k" aria-hidden="true">
        {n}
      </span>
      <div className="team-rec-body">
        <h5>{title}</h5>
        {children}
      </div>
    </div>
  )
}

/** One skill of a workflow, as the engine names it ("paged-services v1 (provisional)", D679): its name opens it in the Library's Skills tab,
 *  and the words after it say where it stands. Any other text is shown as it is. */
export function SkillRef({ text }: { text: string }): ReactElement {
  const m = /^([a-z0-9][a-z0-9-]*) v(\d+) \((provisional|proven)\)$/.exec(text)
  if (!m) return <>{text}</>
  return (
    <>
      <Link to={libraryRoute({ tab: 'skills', entry: libraryEntry(m[1], m[2]) })} title={`See ${m[1]}, version ${m[2]}, in the Library`}>
        {m[1]}
      </Link>
      {` v${m[2]}, ${m[3] === 'proven' ? 'proven' : 'on trial'}`}
    </>
  )
}

/** The template a workflow ran on (D805). A workflow's own template (D628, "W-6 template v1") is kept with the run, not in the library, so its files
 *  and checks are shown here; a library template is a link to its page, with what the run did with it and why. */
export function TemplateLines({ h }: { h: PartHow }): ReactElement {
  const wt = h.workflowTemplate
  const lib = h.library
  return (
    <>
      {wt ? (
        <div className="team-wtpl">
          <p>{`Template: ${wt.label}, this workflow’s own template (kept with the run, not in the library)`}</p>
          <ul className="team-rec-list">
            {wt.files.map((f) => (
              <li key={f.path}>
                <span>
                  <code>{f.path}</code>
                  {f.format ? ` (${f.format})` : ''}
                  {f.fields.length > 0 && ` · names ${f.fields.join(', ')}`}
                  {f.checks.length > 0 && (
                    <>
                      {': '}
                      {f.checks.join(' ')}
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        !lib && <p>{`Template: ${h.template || 'none'}`}</p>
      )}
      {lib && (
        <div className="team-ltpl">
          <p>
            {wt ? 'Library template: ' : 'Template: '}
            <Link
              to={libraryRoute({ tab: 'templates', entry: libraryEntry(lib.template, lib.version) })}
              title={`See ${lib.template}${lib.version !== null ? `, version ${lib.version}` : ''}, in the Library`}
            >
              {`${lib.template}${lib.version !== null ? ` v${lib.version}` : ''}`}
            </Link>{' '}
            <ActionChip action={lib.action} />
          </p>
          {lib.reason && <p className="team-why">{lib.reason}</p>}
          {lib.tooFewFacts && <p className="team-why">{tooFewWords(lib.tooFewFacts)}</p>}
        </div>
      )}
    </>
  )
}

function PartBody({ part, state, record }: { part: StudioPart; state: TeamState; record: PartRecord }): ReactElement {
  const who = PERSONAS[part.person]
  const runsOn = record.how.length > 0
  return (
    <div className="team-rec">
      <Row n={1} title="Goal">
        <p>{plain(record.goal || `Make this part of your ${noun(state)}.`)}</p>
      </Row>
      <Row n={2} title="Method">
        <p className="team-mono">{plain(record.method || `Made by ${who.name} to the plan.`)}</p>
      </Row>
      {runsOn && (
        <Row n={3} title="Runs on">
          {record.how.map((h) => (
            <div key={h.workflow}>
              <p className="team-mono">{`${record.how.length > 1 ? `${h.workflow}: ` : ''}${h.model} · ${h.effort}`}</p>
              <TemplateLines h={h} />
              <p>
                {'Skills: '}
                {h.skills.length === 0
                  ? 'none'
                  : h.skills.map((s, i) => (
                      <Fragment key={s}>
                        {i > 0 ? ', ' : ''}
                        <SkillRef text={s} />
                      </Fragment>
                    ))}
              </p>
              {h.reason ? <p>{plain(h.reason)}</p> : <></>}
            </div>
          ))}
        </Row>
      )}
      <Row n={runsOn ? 4 : 3} title="Output">
        {record.output.length ? <Lines rows={record.output} /> : <p>{part.st === 'done' ? 'The part, on the page.' : 'Not made yet.'}</p>}
      </Row>
      <Row n={runsOn ? 5 : 4} title="Check">
        {record.check.length ? <Lines rows={record.check} /> : <p>{record.checked ? `Checked with the whole ${noun(state)}.` : 'Nora checks it once it lands.'}</p>}
      </Row>
      {record.questions.length > 0 && (
        <Row n="?" title="Questions">
          <QuestionList rows={record.questions} />
        </Row>
      )}
      {record.history.length > 1 && (
        <Row n="↻" title="History">
          <Lines rows={record.history.map((h) => ({ text: h.fix ? `Fix: ${h.name}` : 'First made', met: h.done ? true : null }))} />
        </Row>
      )}
    </div>
  )
}

function ArtBody({ record, onOpenPart }: { record: DeliverableRecord; onOpenPart: (sec: string) => void }): ReactElement {
  const who = [...new Set(record.method.map((p) => PERSONAS[p.person].name))]
  return (
    <div className="team-rec">
      <Row n={1} title="Goal">
        <p>{plain(record.goal || 'What you asked for.')}</p>
      </Row>
      <Row n={2} title="Method">
        {record.method.length ? (
          <>
            <p>{`${record.method.length} part${record.method.length === 1 ? '' : 's'}, made by ${who.join(', ')}:`}</p>
            <ul className="team-rec-list">
              {record.method.slice(0, 14).map((p) => (
                <li key={p.sec}>
                  <i className={`team-mark ${p.done ? 'y' : 'w'}`} aria-hidden="true">
                    {MARK(p.done ? true : null)}
                  </i>
                  <button type="button" className="team-link" onClick={() => onOpenPart(p.sec)}>
                    {plain(p.name)}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>Made by the team.</p>
        )}
      </Row>
      <Row n={3} title="Output">
        <p className="team-mono">{record.file.split('/').pop() || 'The file'}</p>
      </Row>
      <Row n={4} title="Check">
        <p>
          {record.parts
            ? record.partsDone === record.parts
              ? 'Every part passed Nora’s checks.'
              : `${record.partsDone} of ${record.parts} parts done and checked so far.`
            : record.items
              ? `Checked by Nora: ${record.itemsMet} of ${record.items} items on your list met in the latest check.`
              : 'Nora checks it once it lands.'}
        </p>
      </Row>
    </div>
  )
}

/** The side panel of one part or one deliverable: who made it, and its record (goal, method, output, check) read from
 *  `GET /api/record`. A part the engine has no record of says so. Esc and the close button leave it. */
export function PartDrawer({
  dept,
  run,
  subject,
  state,
  onClose,
  onOpenPart,
}: {
  dept: string
  run: string | undefined
  subject: DrawerSubject
  state: TeamState
  onClose: () => void
  onOpenPart: (sec: string) => void
}): ReactElement {
  const ref = useRef<HTMLElement>(null)
  const [part, setPart] = useState<Load<PartRecord>>({ status: 'loading' })
  const [art, setArt] = useState<Load<DeliverableRecord>>({ status: 'loading' })
  const key = subject.kind === 'part' ? `part:${subject.sec}` : `art:${subject.name}`

  useEffect(() => {
    let alive = true
    const fail = (err: unknown): Load<never> => (err instanceof ApiError && err.status === 404 ? { status: 'none' } : { status: 'error' })
    if (subject.kind === 'part') {
      setPart({ status: 'loading' })
      fetchPartRecord(dept, subject.sec, run)
        .then((record) => alive && setPart({ status: 'ready', record }))
        .catch((err: unknown) => alive && setPart(fail(err)))
    } else {
      setArt({ status: 'loading' })
      fetchDeliverableRecord(dept, subject.name, run)
        .then((record) => alive && setArt({ status: 'ready', record }))
        .catch((err: unknown) => alive && setArt(fail(err)))
    }
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dept, run, key])

  useEffect(() => {
    ref.current?.focus()
  }, [key])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const found = subject.kind === 'part' ? state.parts.find((p) => p.sec === subject.sec) : undefined
  const who = found ? PERSONAS[found.person] : null
  const load = subject.kind === 'part' ? part : art
  const title = subject.kind === 'part' ? plain(found?.name ?? 'This part') : subject.label

  return (
    <aside ref={ref} className="team-drawer" role="dialog" aria-label={title} tabIndex={-1}>
      <button type="button" className="team-drawer-x iconbtn" aria-label="Close" onClick={onClose}>
        <Icon name="close" />
      </button>
      <div className="team-drawer-head">
        {found && <TeamAvatar who={found.person} size={52} />}
        <div className="team-drawer-who">
          <h4 className="bric">{title}</h4>
          <small>
            {found && who
              ? `${who.name} · ${who.role} · ${partStateWords(found)}${found.fixes ? ` · fixed ${found.fixes === 1 ? 'once' : `${found.fixes} times`}` : ''}`
              : subject.kind === 'art'
                ? subject.file.split('/').pop()
                : ''}
          </small>
        </div>
      </div>
      {load.status === 'loading' && <p className="team-none">Opening its record…</p>}
      {load.status === 'none' && <p className="team-none">{subject.kind === 'part' ? 'This part has no record.' : 'This has no record yet.'}</p>}
      {load.status === 'error' && <p className="team-none">Its record could not be read. Try again.</p>}
      {subject.kind === 'part' && part.status === 'ready' && found && <PartBody part={found} state={state} record={part.record} />}
      {subject.kind === 'art' && art.status === 'ready' && <ArtBody record={art.record} onOpenPart={onOpenPart} />}
    </aside>
  )
}
