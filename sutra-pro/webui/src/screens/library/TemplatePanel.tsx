import { useState } from 'react'
import type { ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import type { ShareRef } from '../../api/sharedLibrary'
import { changeWords, fetchTemplateDetail } from '../../api/templateDetail'
import type { TemplateDetail, TemplateUse } from '../../api/templateDetail'
import { Button, IconButton } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { Mark } from '../../components/ui/Mark'
import { SidePanel } from '../../components/ui/Page'
import { Failed, Nothing, Waiting } from '../../components/ui/States'
import { Select } from '../../components/ui/controls'
import { Wf } from '../../components/ui/lists'
import { libraryAddress, teamRoute } from '../../lib/routes'
import { day } from '../../lib/when'
import { useRead } from '../team/side/useRead'
import { useShelves } from './LibraryPage'
import { ShareDialog } from './ShareDialog'
import { libraryEntry, libraryParams } from './libraryParams'
import type { LibraryEntry } from './libraryParams'
import { Part, RunLink, useLibraryAddress } from './pieces'
import { fieldWords, several, tagOf, useMark, whyWords } from './words'

/** Uses shown before "Show all". */
const FEW = 6

/** What names this template for a share: the three parts of its family (`library/<artifact>/<section>/<slug>`) and the version shown. Null for a template
 *  that came with Sutra, because there is nothing of this computer's to pass on, and for a family of another shape. */
export function shareRefOf(d: TemplateDetail): Extract<ShareRef, { kind: 'template' }> | null {
  const m = /^library\/([a-z0-9-]+)\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(d.family)
  return d.origin === 'agent' && m ? { kind: 'template', artifact: m[1], section: m[2], slug: m[3], version: d.version } : null
}

/** How often it was used and how that went, counted from the uses shown: those that ended, without the run that made it. */
export function usesWords(d: TemplateDetail): string {
  if (d.summary.uses === 0) return 'No workflow has used it yet.'
  const ended = d.uses.filter((u) => !u.madeHere && (u.checks === 'passed' || u.checks === 'failed'))
  const passed = ended.filter((u) => u.checks === 'passed').length
  const all = ended.length === 1 ? 'the one that ended' : ended.length === 2 ? 'both that ended' : `all ${ended.length} that ended`
  const how =
    ended.length === 0 ? '' : passed < ended.length ? `, and ${passed} of the ${ended.length} that ended passed` : d.summary.uses === 1 ? ', and it passed' : `, and ${ended.length === d.summary.uses ? 'all of them' : all} passed`
  return `Used by ${several(d.summary.uses, 'workflow')}${how}.`
}

const useName = (u: TemplateUse): string => u.workflowName ?? tagOf(u.workflow) ?? 'a run'
const useRoute = (u: TemplateUse): string | null => (u.team ? teamRoute(u.team, { run: u.run, tab: 'map', side: u.workflow ? 'workflow' : undefined, of: u.workflow ?? undefined }) : null)

/** One template, beside the list: when a builder should take it, what must be in the file, what code checks, why a workflow got it, and who used it. */
export function TemplatePanel({ entry, family, onClose }: { entry: LibraryEntry; family: string | null; onClose: () => void }): ReactElement {
  const asked = libraryEntry(entry.name, entry.version)
  const { read, again } = useRead(
    () =>
      fetchTemplateDetail(asked, family).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return null
        throw e
      }),
    `${asked}|${family ?? ''}`,
  )
  const frame = (body: ReactElement): ReactElement => (
    <SidePanel label="Template" title={entry.name} sign={<Icon name="tree" size={16} />} onClose={onClose}>
      {body}
    </SidePanel>
  )
  if (read.status === 'loading') return frame(<Waiting label="Loading the template" />)
  if (read.status === 'failed') return frame(<Failed left title="This template could not be read" text="Sutra Pro did not answer. Nothing is lost." onRetry={again} />)
  if (!read.data) return frame(<Nothing left title="The Library does not list it" text="A template that a test run made, or whose maker is not recorded, is never listed." />)
  return frame(<Body d={read.data} />)
}

function Body({ d }: { d: TemplateDetail }): ReactElement {
  const { open } = useLibraryAddress()
  const { dept, nameOf } = useShelves()
  const [sharing, setSharing] = useState(false)
  const [picked, setPicked] = useState(0)
  const [all, setAll] = useState(false)
  const shown = d.versions.find((v) => v.version === d.version)
  const latest = d.versions.length > 0 ? Math.max(...d.versions.map((v) => v.version)) : d.latest
  const ref = shareRefOf(d)
  const team = d.maker?.team ?? dept
  const why = d.uses[picked]
  const ofFiles = d.kind === 'workflow'
  const ended = (x: string): string => x.replace(/([^.!?])$/, '$1.')
  const about = d.useWhen ?? d.description ?? (ofFiles ? `It gives ${d.files.length === 0 ? 'no file' : `the ${several(d.files.length, 'file')} below`}` : `It gives the shape of a ${d.typeLabel}`)
  return (
    <>
      <div className="k-col lb-lead">
        <p className="k-t14 k-f2 k-wrap">
          {ended(about)} {usesWords(d)}
          {d.builtOn && (
            <>
              {' '}
              It builds on{' '}
              {d.builtOn.entry ? (
                <Link className="k-lk lb-under" to={libraryAddress(libraryParams({ tab: 'templates', entry: d.builtOn.entry }))}>
                  {d.builtOn.name ?? d.builtOn.id}
                </Link>
              ) : (
                (d.builtOn.name ?? d.builtOn.id)
              )}
              .
            </>
          )}
        </p>
        <div className="k-row lb-acts">
          {ref && team && (
            <Button icon="share" title="Share it with everyone who uses Sutra" onClick={() => setSharing(true)}>
              Pass on
            </Button>
          )}
          {d.versions.length > 0 && (
            <Select small width={150} label="Version" value={String(d.version)} onChange={(v) => open({ entry: libraryEntry(d.name, v), family: d.family || undefined })} options={d.versions.map((v) => ({ value: String(v.version), label: `Version ${v.version}${v.version === latest ? ', now' : ''}` }))} />
          )}
        </div>
        {d.missing && <p className="k-t13 k-m k-wrap">Made because this was missing: {ended(d.missing)}</p>}
        <p className="k-t13 k-m k-wrap">
          {d.maker ? (
            <>
              Made{d.maker.date ? ` ${day(d.maker.date)}` : ''} by{' '}
              {d.maker.team ? (
                <Link className="k-lk lb-under" to={teamRoute(d.maker.team, { run: d.maker.run, tab: 'plan' })}>
                  {d.maker.workflow ? tagOf(d.maker.workflow) : 'a run'} of {nameOf(d.maker.team)}
                </Link>
              ) : (
                (tagOf(d.maker.workflow) ?? 'a run')
              )}
              .{' '}
            </>
          ) : (
            d.origin !== 'agent' && 'It came with Sutra. '
          )}
          {shown?.changes && `${changeWords(shown.changes)}.`}
        </p>
      </div>

      {ofFiles ? <FilesAndRules d={d} /> : <FieldsAndRules d={d} />}

      {why && (!ofFiles || why.outputs.length > 0) && (
        <Part title={ofFiles ? `What ${useName(why)} made with it` : `Why ${useName(why)} got it`}>
          {(ofFiles ? [] : whyWords(why)).map((line, i) => (
            <p key={i} className="k-t14 k-f2 k-wrap">
              {line}
            </p>
          ))}
          {why.outputs.length > 0 && (
            <p className="k-t13 k-m k-wrap">
              {!ofFiles && 'It made '}
              {why.outputs.map((o, i) => (
                <span key={o.name}>
                  {i > 0 && ', '}
                  {o.exists && why.team ? (
                    <Link className="k-lk lb-under" to={teamRoute(why.team, { file: o.name, run: why.run, tab: 'files' })}>
                      {o.name}
                    </Link>
                  ) : (
                    `${o.name} (no longer there)`
                  )}
                </span>
              ))}
              .
            </p>
          )}
        </Part>
      )}

      {d.uses.length > 0 && (
        <Part title="Used last by" end={d.usesTotal > FEW ? d.usesTotal : undefined}>
          <ul className="lb-list lb-uses k-t14">
            {(all ? d.uses : d.uses.slice(0, FEW)).map((u, i) => (
              <li key={i} aria-current={i === picked || undefined}>
                <Mark size={15} state={useMark[u.checks].mark} label={useMark[u.checks].label} />
                <RunLink to={useRoute(u)}>
                  <Wf tag={u.workflowName ? tagOf(u.workflow) : undefined} name={useName(u)} />
                </RunLink>
                <span className="k-t12 k-m" title={u.madeHere ? 'The run that made it: it is not counted as a use' : undefined}>
                  {u.madeHere ? 'made it' : day(u.date)}
                </span>
                {d.uses.length > 1 && (!ofFiles || u.outputs.length > 0) && <IconButton small icon="info" on={i === picked} label={ofFiles ? `What ${useName(u)} made with it` : `Why ${useName(u)} got it`} aria-pressed={i === picked} onClick={() => setPicked(i)} />}
              </li>
            ))}
          </ul>
          {d.uses.length > FEW && !all && (
            <div>
              <Button look="ghost" small onClick={() => setAll(true)}>
                Show {d.usesTotal > d.uses.length ? `the newest ${d.uses.length}` : `all ${d.uses.length}`}
              </Button>
            </div>
          )}
        </Part>
      )}
      {ref && team && sharing && <ShareDialog name={d.name} item={ref} dept={team} onClose={() => setSharing(false)} />}
    </>
  )
}

/** The fields of a template for one file, and what code checks in them. */
const FieldsAndRules = ({ d }: { d: TemplateDetail }): ReactElement => (
  <>
    <Part title="What must be in it" end={d.fields.length}>
      {d.fields.length === 0 ? (
        <p className="k-t13 k-m">It names no fields.</p>
      ) : (
        <ul className="lb-fields">
          {d.fields.map((f, i) => (
            <li key={`${f.section ?? ''}.${f.name}.${i}`} style={f.depth > 0 ? { paddingLeft: f.depth * 14 } : undefined}>
              <span className="lb-code">{f.name}</span> <span className="k-t12 k-m k-wrap">{fieldWords(f)}</span>
              {f.description && <span className="k-t13 k-m lb-line k-wrap">{f.description}</span>}
            </li>
          ))}
        </ul>
      )}
    </Part>
    <Part title="Code checks" end={d.rules.length || undefined}>
      {d.rules.length === 0 ? <p className="k-t13 k-m">Code checks only that its fields are there.</p> : <RuleList rules={d.rules} />}
    </Part>
  </>
)

/** The files of a template for a whole workflow, each with what code checks in it, and what it leaves to a person. */
const FilesAndRules = ({ d }: { d: TemplateDetail }): ReactElement => (
  <>
    <Part title="The files it makes, and what code checks" end={d.files.length}>
      <ul className="lb-fields">
        {d.files.map((f) => {
          const rules = d.rules.filter((r) => r.fields.includes(f.path))
          return (
            <li key={f.path} className="k-col lb-part">
              <span className="k-wrap">
                <span className="lb-code">{f.path}</span> <span className="k-t12 k-m">{f.format}</span>
              </span>
              {rules.length > 0 ? <RuleList rules={rules} /> : <span className="k-t13 k-m">Only that it is there.</span>}
            </li>
          )
        })}
      </ul>
    </Part>
    {d.unchecked.length > 0 && (
      <Part title="Code does not check">
        <ul className="k-col lb-lines k-t14">
          {d.unchecked.map((why, i) => (
            <li key={i} className="k-f2 k-wrap">
              {why}
            </li>
          ))}
        </ul>
      </Part>
    )}
  </>
)

const RuleList = ({ rules }: { rules: TemplateDetail['rules'] }): ReactElement => (
  <ul className="lb-list k-t14">
    {rules.map((r, i) => (
      <li key={i} title={[r.fields.length > 0 ? `In ${r.fields.join(', ')}` : 'In the whole file', r.from === 'generic' ? 'from the template it builds on' : ''].filter(Boolean).join(', ')}>
        <Mark state="done" size={15} />
        <span className="k-f2 k-gr k-wrap">{r.text}</span>
      </li>
    ))}
  </ul>
)
